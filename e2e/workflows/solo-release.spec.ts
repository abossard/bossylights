import { expect, test } from "../engine";
import type { Locator, Page } from "@playwright/test";
import { isDeepStrictEqual } from "node:util";
import { send, sent } from "../api";
import { expectFade, expectNoDroppedFrames, expectValue, timeOf } from "../checks";
import type { Frame } from "../frames";

const OUTPUT = 1;
/** The Fade out of Cue stack 1: the text in the field "Fade out", and the time in milliseconds. */
const FADE_OUT = "1";
const FADE_OUT_MS = 1000;

/** Each channel of universe 1 that is not 0, with its value, for example { "1/21": 5 }. */
type Lit = Record<string, number>;

const litOf = (channels: number[]): Lit => Object.fromEntries(channels.flatMap((value, at): [string, number][] => (value > 0 ? [[`1/${at + 1}`, value]] : [])));

/** The output at rest: the colour macro of the Mover, 5 at 1/21. */
const REST: Lit = { "1/21": 5 };
/** Cue stack 1: the UV wash at full, 255 at its dimmer at 1/27. */
const UV: Lit = { "1/27": 255 };
/** Cue stack 2: the Mover at full, 255 at its two dimmer channels, Spot at 1/6 and Wash at 1/14. */
const MOVER: Lit = { "1/6": 255, "1/14": 255 };
/** The programmer: the Ball at full, 255 at its master dimmer at 1/36. */
const BALL: Lit = { "1/36": 255 };

/** The debug mode of the output (Q50): each channel of universe 1 that is not 0. */
async function litAt(engine: string) {
  const { first, bytes } = await sent(engine, OUTPUT);
  return { first, full: bytes.length >= 512, lit: litOf(bytes) };
}

/** Checks the debug mode in the UI: each channel of `lit` with its value, and no other channel that is not 0. */
async function expectLit(debug: Locator, lit: Lit) {
  await expect(debug.locator("[data-channel]")).toHaveCount(Object.keys(lit).length);
  for (const [channel, value] of Object.entries(lit)) await expect(debug.locator(`[data-channel="${channel}"]`)).toHaveAttribute("data-value", String(value));
}

/** Checks the output at `engine` and the debug mode in the UI: `lit`. */
async function expectOutput(engine: string, debug: Locator, lit: Lit) {
  await expect.poll(() => litAt(engine)).toEqual({ first: 1, full: true, lit });
  await expectLit(debug, lit);
}

/** Turns on the debug mode of the DDP output to `to` in the output list. */
async function debugOf(page: Page, to: string) {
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

/** In the programmer, presses the button of `fixture` and moves its Intensity to full. */
async function full(page: Page, fixture: string) {
  const programmer = page.getByRole("region", { name: "Programmer" });
  await toggle(programmer.getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: fixture, exact: true }), true);
  const intensity = programmer.getByRole("slider", { name: "Intensity", exact: true });
  await intensity.focus();
  await intensity.press("End");
  await expect(intensity).toHaveAttribute("aria-valuenow", await intensity.getAttribute("aria-valuemax") ?? "");
}

/** Puts `fixture` at full in the programmer and presses Record. The new cue stack `name` starts, and the output does not change (M12). */
async function record(page: Page, engine: string, debug: Locator, fixture: string, lit: Lit, name: string) {
  await full(page, fixture);
  await expectOutput(engine, debug, lit);
  await page.getByRole("region", { name: "Programmer" }).getByRole("button", { name: "Record", exact: true }).click();
  await expect(buttonOf(page, name)).toHaveAttribute("aria-pressed", "true");
  await expectOutput(engine, debug, lit);
}

/** The list "Running" (Q29, A 47). */
const runningOf = (page: Page) => page.getByRole("region", { name: "Running", exact: true });

/** The item of the cue stack `name` in the list "Running". */
const itemOf = (page: Page, name: string) => runningOf(page).getByRole("listitem").filter({ has: page.getByText(name, { exact: true }) });

/** Checks that the list "Running" has one item for each cue stack of `names`, each with the button Stop, and no other item. */
async function expectRunning(page: Page, names: string[]) {
  await expect(runningOf(page).getByRole("listitem")).toHaveCount(names.length);
  for (const name of names) await expect(itemOf(page, name).getByRole("button", { name: "Stop", exact: true })).toHaveCount(1);
}

/** The time of the frame of the change: the first frame of `device` after the time `after` that is not the same as the frame at `after`. */
function changeOf(frames: Frame[], device: string, after: number): number {
  const own = frames.filter((frame) => frame.device === device);
  const last = own.filter((frame) => timeOf(frame) <= after).at(-1);
  const changed = own.find((frame) => timeOf(frame) > after && !isDeepStrictEqual(frame.channels, last?.channels));
  if (!changed) throw new Error(`The output did not change after ${after} ms.`);
  return timeOf(changed);
}

// RUNNING-STOP (Q28, Q29): the list "Running" shows each cue stack that plays now, also a cue stack on a page of Execute that does not show.
// Cue stack 1 (the UV wash at full, Fade out 1 s) plays on Page 2, and Cue stack 2 (the Mover at full, Fade out 0 s) plays on Page 1, which shows.
// The programmer holds the Ball at full. A press on Stop of Cue stack 1 in the list stops it: its dimmer goes in a straight line from 255 to 0 in 1 s (M20),
// and the Mover and the Ball keep 255 in each frame. A press on Stop of Cue stack 2 stops it at once, because its Fade out is 0 s. The Ball keeps 255.
// The decision for a missing decision, in DECISIONS.md:
// (A 47) The desk has the list "Running", as the Playback status window of MagicQ. It has one item for each cue stack that plays, from each page of Execute.
// Each item shows the name of the cue stack and the button "Stop". A press on Stop stops that cue stack with its Fade out, as a press on its button.
// The item goes from the list at once, as the button shows the stop at once (A 40).
test("the list Running shows each cue stack that plays, also from another page of Execute; Stop in the list stops one cue stack with its Fade out, and the other cue stack and the programmer keep their output", { tag: ["@RUNNING-STOP"] }, async ({ page, engine: ENGINE, network, clock, recording, check }) => {
  await page.goto(`/?engine=ws://${ENGINE}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");

  // The output of OUT-DDP to a fake DDP device, set before the item, in debug mode. The output is at rest. The mark keeps the patch and the output for the checks.
  const device = await network.plug("Strip");
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: "60" } })).toBe("Accepted");
  const debug = await debugOf(page, device.address);
  await expectOutput(ENGINE, debug, REST);
  await clock.advance(100);
  await recording.mark();

  // No cue stack plays: the list Running is empty.
  await expectRunning(page, []);

  // Record Cue stack 1 with the UV wash at full, and set its Fade out to 1 s in its options. It plays.
  await record(page, ENGINE, debug, "UV wash", { ...REST, ...UV }, "Cue stack 1");
  const execute = page.getByRole("region", { name: "Execute", exact: true });
  const optionsButton = execute.getByRole("button", { name: "Cue stack options", exact: true });
  await toggle(optionsButton, true);
  await buttonOf(page, "Cue stack 1").click();
  const fadeOut = page.getByRole("region", { name: "Options of Cue stack 1", exact: true }).getByLabel("Fade out", { exact: true });
  await fadeOut.fill(FADE_OUT);
  await fadeOut.press("Enter");
  await expect(fadeOut).toHaveValue(FADE_OUT);
  await toggle(optionsButton, false);
  await expect(buttonOf(page, "Cue stack 1")).toHaveAttribute("aria-pressed", "true");

  // Add Page 2, move Cue stack 1 to its first cell, then show Page 1. Cue stack 1 keeps its output.
  await execute.getByRole("button", { name: "Add page", exact: true }).click();
  await execute.getByRole("tab", { name: "Page 1", exact: true }).click();
  await execute.getByRole("button", { name: "Move", exact: true }).click();
  await buttonOf(page, "Cue stack 1").click();
  await execute.getByRole("tab", { name: "Page 2", exact: true }).click();
  await execute.getByRole("grid").getByRole("gridcell", { name: "Column 1, row 1", exact: true }).click();
  await expect(buttonOf(page, "Cue stack 1")).toHaveAttribute("aria-pressed", "true");
  await execute.getByRole("tab", { name: "Page 1", exact: true }).click();
  await expect(buttonOf(page, "Cue stack 1")).toHaveCount(0);
  await expectOutput(ENGINE, debug, { ...REST, ...UV });

  // Record Cue stack 2 with the Mover at full on Page 1. It plays. Then put the Ball at full in the programmer.
  await record(page, ENGINE, debug, "Mover", { ...REST, ...UV, ...MOVER }, "Cue stack 2");
  await full(page, "Ball");
  await expectOutput(ENGINE, debug, { ...REST, ...UV, ...MOVER, ...BALL });

  // The list Running shows the two cue stacks, also Cue stack 1 on Page 2, which does not show.
  await expectRunning(page, ["Cue stack 1", "Cue stack 2"]);
  await clock.advance(100);

  // Press Stop on Cue stack 1 in the list, and advance the Fade out and 0.5 s more. Cue stack 1 goes from the list at once, and Cue stack 2 stays in it.
  const running = await clock.now();
  await itemOf(page, "Cue stack 1").getByRole("button", { name: "Stop", exact: true }).click();
  await expectRunning(page, ["Cue stack 2"]);
  await clock.advance(FADE_OUT_MS + 500);
  const last = await clock.now();
  const stopped = recording.read();
  // The UV wash has no jump channel, so the frame of the stop has the same values as the frames before it: it is the last frame before the first change.
  const changed = changeOf(stopped.frames, device.name, running);
  const stop = timeOf(stopped.frames.filter((frame) => frame.device === device.name && timeOf(frame) < changed).at(-1)!);
  check(expectFade(stopped, { fixture: "UV wash", channel: "Dimmer", from: stop, to: stop + FADE_OUT_MS, start: 255, end: 0, tolerance: { frames: 0, value: 1 } }));
  check(expectValue(stopped, { fixture: "UV wash", channel: "Dimmer", from: stop + FADE_OUT_MS, to: last, value: 0 }));
  check(expectNoDroppedFrames(stopped, { fixture: "UV wash", channel: "Dimmer", from: running, to: last }));
  for (const channel of ["Spot: Dimmer", "Wash: Dimmer"]) check(expectValue(stopped, { fixture: "Mover", channel, from: running, to: last, value: 255 }));
  check(expectValue(stopped, { fixture: "Ball", channel: "Master Dimmer", from: running, to: last, value: 255 }));
  await expectOutput(ENGINE, debug, { ...REST, ...MOVER, ...BALL });
  await expectRunning(page, ["Cue stack 2"]);

  // Press Stop on Cue stack 2 in the list. Its Fade out is 0 s: the Mover goes to rest at once. The list is empty, and the programmer keeps the Ball at full.
  await itemOf(page, "Cue stack 2").getByRole("button", { name: "Stop", exact: true }).click();
  await expectRunning(page, []);
  await expect(buttonOf(page, "Cue stack 2")).toHaveAttribute("aria-pressed", "false");
  await expectOutput(ENGINE, debug, { ...REST, ...BALL });
});
