import { expect, test } from "../engine";
import type { Locator, Page } from "@playwright/test";
import { createSocket } from "node:dgram";
import { query, send, sent } from "../api";
import { LAYOUTS, barControls, expectLamp, expectStatusColour, toolsOf, useLayout } from "../layout";
import { plugWidget } from "../widget";

const OUTPUT = 12;
/** The Mover of the garage rig (Q58): its intensity sets its two dimmer channels, Spot at 1/6 and Wash at 1/14. Its colour macro at 1/21 stays at 5. */
const SPOT = 6;
const WASH = 14;
/** The UV wash: its dimmer is at 1/27. */
const UV = 27;

/** The output: the intensity of the Mover on 1/6 and 1/14, and the intensity of the UV wash on 1/27. */
type Output = { mover: number; uv: number };

/** The debug mode of the output (Q50): the dimmer channels of the Mover and the UV wash, 1/21, and the number of channels of universe 1 that are not 0. */
async function levels(engine: string) {
  const { first, bytes } = await sent(engine, OUTPUT);
  return { first, spot: bytes[SPOT - 1], wash: bytes[WASH - 1], uv: bytes[UV - 1], at21: bytes[20], lit: bytes.filter((value) => value !== 0).length };
}

/** What `levels` gives for `output`: the colour macro of the Mover stays at 5, and each channel that is not 0 adds to `lit`. */
const levelsOf = ({ mover, uv }: Output) => ({ first: 1, spot: mover, wash: mover, uv, at21: 5, lit: 1 + [mover, mover, uv].filter((value) => value !== 0).length });

/** Checks `output` in the debug mode of the output. `why` names the step in a failure. */
const expectOutput = (engine: string, output: Output, why: string) => expect.poll(() => levels(engine), { message: why }).toEqual(levelsOf(output));

const statusOf = (page: Page) => page.getByTestId("status");
const executeOf = (page: Page) => page.getByRole("region", { name: "Execute", exact: true });
const buttonOf = (page: Page, name: string) => executeOf(page).getByRole("grid").getByRole("button", { name: new RegExp(`^${name}\\b`) });
const lockOf = (page: Page) => toolsOf(page).getByRole("button", { name: "Lock", exact: true });

/** Presses the toggle button `button` and checks that it is then `pressed`. */
async function toggle(button: Locator, pressed: boolean) {
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", String(pressed));
}

/** Programmer: select `fixture`, set its intensity to full and press Record. A new cue stack holds the value and plays. Then the layout Show shows. */
async function record(page: Page, fixture: string) {
  await useLayout(page, "Programmer");
  const programmer = page.getByRole("region", { name: "Programmer", exact: true });
  await programmer.getByRole("button", { name: fixture, exact: true }).click();
  const intensity = programmer.getByRole("slider", { name: "Intensity", exact: true });
  await intensity.focus();
  await intensity.press("End");
  await expect(intensity).toHaveAttribute("aria-valuenow", "100");
  await programmer.getByRole("button", { name: "Record", exact: true }).click();
  await useLayout(page, "Show");
}

/**
 * Moves the Grand Master in the bar 10% down, to `percent`. The test continues when the desk shows the new level, or when the status is not "connected":
 * then the desk did not take the reply of the engine. The checks after it read the desk at once.
 */
async function grandMasterDown(page: Page, percent: number) {
  const master = (await barControls(page)).getByRole("slider", { name: "Grand Master", exact: true });
  await master.focus();
  await master.press("PageDown");
  await expect.poll(async () => (await statusOf(page).textContent()) !== "connected" || (await master.getAttribute("aria-valuenow")) === String(percent)).toBe(true);
}

/** What Execute, the options of Cue stack 1 and Lock show now, read at once. Each part of Execute gives one of these values. */
async function shown(page: Page) {
  const execute = executeOf(page);
  const options = page.getByRole("region", { name: "Options of Cue stack 1", exact: true });
  const valuesOf = (field: Locator) => field.evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value));
  const pressedOf = (buttons: Locator) => buttons.evaluateAll((all) => all.map((button) => button.getAttribute("aria-pressed")));
  const pickedIn = (name: string) => options.getByRole("radiogroup", { name, exact: true }).getByRole("radio", { checked: true }).allInnerTexts();
  return {
    pages: await execute.getByRole("tablist", { name: "Page", exact: true }).getByRole("tab").allInnerTexts(),
    buttons: await execute.getByRole("grid").getByRole("button").evaluateAll((all) => all.map((button) => ({ name: (button as HTMLElement).innerText, pressed: button.getAttribute("aria-pressed") }))),
    defaultFadeOut: await valuesOf(execute.getByLabel("Default Fade out", { exact: true })),
    lock: await pressedOf(lockOf(page)),
    priorityLevel: await pickedIn("Priority level"),
    fadeOut: await valuesOf(options.getByLabel("Fade out", { exact: true })),
    soloGroup: await valuesOf(options.getByLabel("Solo group", { exact: true })),
    timing: await pickedIn("Timing"),
    order: await pickedIn("Order"),
  };
}

/** What `shown` gives while Cue stack 1 plays the Mover and its options show: the values of a new cue stack and of a new show. */
const KEPT = {
  pages: ["Page 1"],
  buttons: [{ name: "Cue stack 1", pressed: "true" }],
  defaultFadeOut: ["0"],
  lock: ["false"],
  priorityLevel: ["Normal"],
  fadeOut: ["0"],
  soloGroup: [""],
  timing: ["Chase timing"],
  order: ["Loop"],
};

/** In each layout, each fault that shows is in Execute, and Execute shows one fault when it shows. Then the layout Show shows again. */
async function expectFaultInExecuteOnly(page: Page, why: string) {
  for (const layout of LAYOUTS) {
    await useLayout(page, layout);
    const execute = (await executeOf(page).isVisible()) ? 1 : 0;
    expect({ layout, faults: await page.getByRole("alert").count(), inExecute: await executeOf(page).getByRole("alert").count() }, why).toEqual({ layout, faults: execute, inExecute: execute });
  }
  await useLayout(page, "Show");
}

/**
 * The connection of the desk to the engine goes through the test. `spoil` puts the bad value `value` in place of the part `part` in the next `Changed` reply
 * that brings the Grand Master level `level`. `partsAt(level)` gives the value of the part in each `Changed` reply with that level that went to the desk.
 */
async function between(page: Page, engine: string) {
  let next: { part: string; value: unknown; level: number } | undefined;
  let part: string | undefined;
  const seen: Array<{ level: number; value: unknown }> = [];
  await page.routeWebSocket(`ws://${engine}/api`, (desk) => {
    const server = desk.connectToServer();
    server.onMessage((message) => {
      const reply: unknown = JSON.parse(String(message));
      const changed = typeof reply === "object" && reply !== null && "Changed" in reply ? (reply.Changed as Record<string, unknown> & { state: { master: number } }) : undefined;
      if (changed === undefined || part === undefined) return desk.send(message);
      if (next !== undefined && changed.state.master === next.level) {
        changed[next.part] = next.value;
        next = undefined;
        desk.send(JSON.stringify(reply));
      } else desk.send(message);
      seen.push({ level: changed.state.master, value: changed[part] });
    });
  });
  return {
    spoil: (spoiled: string, value: unknown, level: number) => {
      part = spoiled;
      next = { part: spoiled, value, level };
    },
    partsAt: (level: number) => seen.filter((each) => each.level === level).map((each) => each.value),
  };
}

/**
 * Each part of Execute, a bad value of it, and the press that makes the engine send a good value of it. A desk that keeps the bad value shows other values than `KEPT`:
 * no button of Cue stack 1, no page, Lock on, no priority level, a Fade out of 2, the solo group 7, no order, no timing, or a Default Fade out of "soon".
 * Record in the programmer makes a new cue stack, so the engine sends each part of Execute again. Only a press on Lock changes `locked`.
 */
const PARTS: Array<{ part: string; bad: (look: number) => unknown; good: "Record" | "Lock" }> = [
  { part: "buttons", bad: (look) => [{ look }], good: "Record" },
  { part: "pages", bad: () => 0, good: "Record" },
  { part: "locked", bad: () => "yes", good: "Lock" },
  { part: "priorities", bad: (look) => [{ look, priority: "Highest" }], good: "Record" },
  { part: "fade_outs", bad: (look) => [{ look, seconds: "2" }], good: "Record" },
  { part: "solo_groups", bad: (look) => [{ look, group: 7 }], good: "Record" },
  { part: "chase_orders", bad: (look) => [{ look, order: "Sideways" }], good: "Record" },
  { part: "timings", bad: (look) => [{ look, timing: "Steps" }], good: "Record" },
  { part: "default_fade_out", bad: () => "soon", good: "Record" },
];

// EXECUTE-PART-FAULT (FR10.1, DP10.1): the desk checks each part of a Changed reply of the engine on its own. The operator records Cue stack 1 with the Mover at full,
// and opens its options. Then a reply of the engine brings a bad part of Execute, with the Grand Master at 90%. Execute shows a fault, and no other view shows one.
// The status stays connected, and Execute and the options of Cue stack 1 keep the last good values. The Grand Master in the bar still sets the DMX output: 230 on the Mover.
// The next reply has no new value of the part (null), with the Grand Master at 80%: the fault stays, Execute keeps the last good values, and the Mover gets 204.
// Then the engine sends a good value of the part: Record in the programmer makes Cue stack 2 with the UV wash at full, or a press on Lock turns Lock on.
// The fault goes, Execute shows the good values, and the Grand Master at 70% gives 179. A press on the button of Cue stack 1 in Execute stops it: the Mover goes to 0.
for (const { part, bad, good } of PARTS) {
  test(`a bad ${part} in a reply of the engine shows a fault in Execute only: the status stays connected, the Grand Master sets the DMX output, Execute keeps the last good values also after a reply with no new ${part}, and a good ${part} removes the fault`, { tag: ["@EXECUTE-PART-FAULT"] }, async ({ page, engine: ENGINE }) => {
    const udp = createSocket("udp4");
    await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
    try {
      const desk = await between(page, ENGINE);
      await page.goto(`/?engine=ws://${ENGINE}/api`);
      await expect(statusOf(page)).toHaveText("connected");

      // The output of OUT-DDP, set before the item. The output is at rest.
      expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: `127.0.0.1:${udp.address().port}`, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: null } })).toBe("Accepted");
      await expectOutput(ENGINE, { mover: 0, uv: 0 }, "at rest");

      // Record Cue stack 1 with the Mover at full. It plays. Then open its options.
      await record(page, "Mover");
      await expect(buttonOf(page, "Cue stack 1")).toHaveAttribute("aria-pressed", "true");
      await expectOutput(ENGINE, { mover: 255, uv: 0 }, "Cue stack 1 plays");
      await toggle(executeOf(page).getByRole("button", { name: "Cue stack options", exact: true }), true);
      await buttonOf(page, "Cue stack 1").click();
      await expect(page.getByRole("region", { name: "Options of Cue stack 1", exact: true })).toHaveCount(1);
      expect(await shown(page), "Execute before the bad part").toEqual(KEPT);
      expect(await page.getByRole("alert").count(), "no fault before the bad part").toBe(0);

      // A reply with the Grand Master at 90% brings a bad part of Execute.
      const look = (await query(ENGINE)).looks.find((each) => each.name === "Cue stack 1")?.look ?? 0;
      desk.spoil(part, bad(look), 230);
      await grandMasterDown(page, 90);
      expect(await statusOf(page).textContent(), `the status stays connected after a bad ${part}`).toBe("connected");
      await expectStatusColour(statusOf(page), "neutral", `a bad ${part}`);
      expect(await executeOf(page).getByRole("alert").count(), `a bad ${part} shows a fault in Execute`).toBe(1);
      expect(await shown(page), `Execute keeps the last good values after a bad ${part}`).toEqual(KEPT);
      await expectOutput(ENGINE, { mover: 230, uv: 0 }, `the Grand Master at 90% sets the DMX output after a bad ${part}`);
      await expectFaultInExecuteOnly(page, `a bad ${part} shows a fault in Execute only`);

      // The next reply has no new value of the part, with the Grand Master at 80%. The fault stays, and Execute keeps the last good values.
      await grandMasterDown(page, 80);
      expect(new Set(desk.partsAt(204)), `the reply with the Grand Master at 80% has no new ${part}`).toEqual(new Set([null]));
      expect(await statusOf(page).textContent(), `the status stays connected after a reply with no new ${part}`).toBe("connected");
      expect({ faults: await page.getByRole("alert").count(), inExecute: await executeOf(page).getByRole("alert").count() }, `a reply with no new ${part} does not remove the fault`).toEqual({ faults: 1, inExecute: 1 });
      expect(await shown(page), `Execute keeps the last good values after a reply with no new ${part}`).toEqual(KEPT);
      await expectOutput(ENGINE, { mover: 204, uv: 0 }, `the Grand Master at 80% sets the DMX output with the fault of ${part}`);

      // The engine sends a good value of the part. The next reply, with the Grand Master at 70%, finds the fault gone and the good values in Execute.
      if (good === "Record") await record(page, "UV wash");
      else await lockOf(page).click();
      await grandMasterDown(page, 70);
      expect(await statusOf(page).textContent(), `the status stays connected after a good ${part}`).toBe("connected");
      expect(await page.getByRole("alert").count(), `a good ${part} removes the fault`).toBe(0);
      const goodValues = good === "Record" ? { ...KEPT, buttons: [...KEPT.buttons, { name: "Cue stack 2", pressed: "true" }] } : { ...KEPT, lock: ["true"] };
      expect(await shown(page), `Execute shows the good ${part}`).toEqual(goodValues);
      const uv = good === "Record" ? 179 : 0;
      await expectOutput(ENGINE, { mover: 179, uv }, `the Grand Master at 70% sets the DMX output after a good ${part}`);

      // Execute works with the good values: a press on the button of Cue stack 1 stops it.
      await toggle(executeOf(page).getByRole("button", { name: "Cue stack options", exact: true }), false);
      await toggle(buttonOf(page, "Cue stack 1"), false);
      await expectOutput(ENGINE, { mover: 0, uv }, `the button of Cue stack 1 stops it after a good ${part}`);
    } finally {
      udp.close();
    }
  });
}

/** A `Changed` reply as the test changes it. */
type Changed = Record<string, unknown>;

/** The outputs of `state` or of `project` in a `Changed` reply. */
const outputsIn = (changed: Changed, part: "state" | "project") => (changed[part] as { outputs: unknown[] }).outputs;

/** The views of the desk. A fault shows in the region of the view that reads the bad part. */
const VIEWS = ["Masters", "Execute", "Running", "Outputs", "Show file", "Patch", "Why", "Programmer"];

const outputsOf = (page: Page) => page.getByRole("region", { name: "Outputs", exact: true });
const showFileOf = (page: Page) => page.getByRole("region", { name: "Show file", exact: true });

/**
 * The connection of the desk to the engine goes through the test. `corrupt(change)` changes each `Changed` reply that goes to the desk from now on, until `repair()`.
 * `picture(part)` sends a `Picture` reply to the desk: the picture of the engine now, with `part` in place of its own. `opened()` and `closed()` count the connections that the desk opened and closed.
 */
async function through(page: Page, engine: string) {
  let change: ((changed: Changed) => void) | undefined;
  let toDesk: ((text: string) => void) | undefined;
  let opened = 0;
  let closed = 0;
  await page.routeWebSocket(`ws://${engine}/api`, (desk) => {
    opened += 1;
    const server = desk.connectToServer();
    toDesk = (text) => desk.send(text);
    desk.onClose(() => {
      closed += 1;
    });
    server.onMessage((message) => {
      const reply: unknown = JSON.parse(String(message));
      if (change === undefined || typeof reply !== "object" || reply === null || !("Changed" in reply)) return desk.send(message);
      change(reply.Changed as Changed);
      desk.send(JSON.stringify(reply));
    });
  });
  return {
    corrupt: (next: (changed: Changed) => void) => {
      change = next;
    },
    repair: () => {
      change = undefined;
    },
    picture: async (part: Record<string, unknown>) => toDesk?.(JSON.stringify({ Picture: { ...(await query(engine)), ...part } })),
    opened: () => opened,
    closed: () => closed,
  };
}

/**
 * In each layout, each view that shows has one fault when it is in `readers`, and none when it is not. The page has no fault outside these views. Then the layout Show shows again.
 * The reads do not wait: the test waits for the bad reply first.
 */
async function expectFaultsIn(page: Page, readers: string[], why: string) {
  for (const layout of LAYOUTS) {
    await useLayout(page, layout);
    const faults: Record<string, number> = {};
    for (const view of VIEWS) {
      const region = page.getByRole("region", { name: view, exact: true });
      if (await region.isVisible()) faults[view] = await region.getByRole("alert").count();
    }
    const want = Object.fromEntries(Object.keys(faults).map((view) => [view, readers.includes(view) ? 1 : 0]));
    expect({ layout, faults, page: await page.getByRole("alert").count() }, why).toEqual({ layout, faults: want, page: Object.values(want).reduce((sum, count) => sum + count, 0) });
  }
  await useLayout(page, "Show");
}

/** What Outputs and Show file show now, read in the layout Outputs: the lines of the outputs, the kinds that Add output offers, the save status of the show file, and the frame. */
async function outputsShown(page: Page) {
  await useLayout(page, "Outputs");
  const setup = outputsOf(page).getByRole("button", { name: "Add output", exact: true }).locator("..");
  return {
    lines: await outputsOf(page).getByTestId("outputs").getByRole("listitem").allInnerTexts(),
    kinds: await setup.getByRole("radio").allInnerTexts(),
    save: await showFileOf(page).getByRole("status").allInnerTexts(),
    frame: await outputsOf(page).getByTestId("frame-lit").innerText(),
  };
}

/** The same without the frame, which changes with the DMX output. */
const withoutFrame = ({ lines, kinds, save }: Awaited<ReturnType<typeof outputsShown>>) => ({ lines, kinds, save });

/** A bad part: a change of each `Changed` reply, or a `Picture` reply that the engine sends after the first. */
type Spoil = { changed: (changed: Changed) => void } | { picture: Record<string, unknown> };

/**
 * Each part of the outputs and the show, a bad value of it, and the views that read it (A 112, A 113). No view reads `channels` and `universes`.
 * A desk that does not take the bad part on its own shows no fault in the view, shows a fault in another view, throws an error, or loses the connection.
 */
const OUTPUT_PARTS: Array<{ part: string; bad: string; readers: string[]; spoil: Spoil }> = [
  { part: "show", bad: "a text that is no state", readers: ["Show file"], spoil: { changed: (changed) => void (changed.show = "Broken") } },
  { part: "frame", bad: "a byte of 300", readers: ["Outputs"], spoil: { changed: (changed) => void (changed.frame = [[0, 300]]) } },
  { part: "channels", bad: "a value that is a text", readers: [], spoil: { changed: (changed) => void (changed.channels = [{ universe: 1, address: 1, value: "full" }]) } },
  { part: "universes", bad: "a universe that is a text", readers: [], spoil: { picture: { universes: ["bad"] } } },
  { part: "adapters", bad: "a text", readers: ["Outputs"], spoil: { changed: (changed) => void (changed.adapters = "bad") } },
  { part: "adapters", bad: "a count of 1e12", readers: ["Outputs"], spoil: { changed: (changed) => void (changed.adapters = 1e12) } },
  { part: "ddp", bad: "a number", readers: ["Outputs"], spoil: { changed: (changed) => void (changed.ddp = 42) } },
  { part: "ddp", bad: "a list with a number", readers: ["Outputs"], spoil: { changed: (changed) => void (changed.ddp = [42]) } },
  { part: "state", bad: "a text", readers: ["Masters", "Execute", "Running", "Outputs"], spoil: { changed: (changed) => void (changed.state = "bad") } },
  { part: "project", bad: "a text", readers: ["Outputs"], spoil: { changed: (changed) => void (changed.project = "bad") } },
  { part: "state.outputs", bad: "an element that is a number", readers: ["Outputs"], spoil: { changed: (changed) => void (outputsIn(changed, "state")[OUTPUT - 1] = 42) } },
  { part: "project.outputs", bad: "an element with no kind", readers: ["Outputs"], spoil: { changed: (changed) => void (outputsIn(changed, "project")[OUTPUT - 1] = { Kind: {} }) } },
];

// OUTPUT-PART-FAULT (FR10.1, DP10.1, A 112, A 113): the desk checks each part of the outputs and the show on its own. The garage rig has a DDP device on output 12 that runs, and a DMX USB Pro that is plugged in.
// The operator records Cue stack 1 with the Mover at full. Then each reply of the engine brings a bad part, and the Grand Master moves to 90%. The desk throws no error and keeps its one connection, and the status stays connected.
// The views that read the part show one fault, and no other view and no other place shows one. Each view keeps its last good values: the lines and the lamp of Outputs, the kinds in Add output, the save status of the show file, and the frame.
// A press on the button of Cue stack 1 in Execute stops it (the Mover goes to 0), and a second press starts it (the Mover goes to 230). Then the replies are good again, and a press stops Cue stack 1: the fault goes, and the views show the good values.
for (const { part, bad, readers, spoil } of OUTPUT_PARTS) {
  test(`a bad ${part} (${bad}) in a reply of the engine shows a fault in ${readers.length === 0 ? "no view" : readers.join(", ")} only: no error, the status stays connected, each view keeps its last good values, a press in Execute sets the DMX output, and a good ${part} removes the fault`, { tag: ["@OUTPUT-PART-FAULT"] }, async ({ page, engine: ENGINE, adapters, network, clock }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const device = await network.plug("Strip");
    const widget = await plugWidget(adapters, "EN000001");
    try {
      const desk = await through(page, ENGINE);
      await page.goto(`/?engine=ws://${ENGINE}/api`);
      await expect(statusOf(page)).toHaveText("connected");
      /** The desk has no error, its one connection, and the status connected. The reads do not wait. */
      const expectKept = async (why: string) =>
        expect({ errors, opened: desk.opened(), closed: desk.closed(), status: await statusOf(page).textContent() }, why).toEqual({ errors: [], opened: 1, closed: 0, status: "connected" });

      // The output of OUT-DDP on the device runs. Cue stack 1 plays the Mover at full.
      expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: null } })).toBe("Accepted");
      await clock.advance(120);
      await useLayout(page, "Outputs");
      await expect(page.getByTestId("outputs")).toContainText(`DDP to ${device.address}, running`);
      for (const name of [`DDP ${device.address}`, "DMX USB Pro"]) await expect(outputsOf(page).getByRole("radio", { name, exact: true })).toHaveCount(1);
      await record(page, "Mover");
      await expect(buttonOf(page, "Cue stack 1")).toHaveAttribute("aria-pressed", "true");
      await expectOutput(ENGINE, { mover: 255, uv: 0 }, "Cue stack 1 plays");
      const before = await outputsShown(page);
      expect(before.kinds, "Add output offers the DDP device and the DMX USB Pro").toEqual(["DDP", `DDP ${device.address}`, "DMX USB Pro"]);
      expect({ lines: before.lines.length, save: before.save.length, frame: before.frame }, "Outputs and Show file before the bad part").toEqual({ lines: 1, save: 1, frame: "1/6 255 · 1/14 255 · 1/21 5" });
      await expectLamp(page.getByTestId("outputs").getByRole("listitem"), true, "the output that runs, before the bad part");
      await expectFaultsIn(page, [], "no fault before the bad part");

      // A bad part comes in the replies of the engine. The Grand Master moves to 90%. The test goes on when the desk took the reply: it shows its effect, or it lost the connection, or it threw an error.
      if ("changed" in spoil) desk.corrupt(spoil.changed);
      else await desk.picture(spoil.picture);
      const master = (await barControls(page)).getByRole("slider", { name: "Grand Master", exact: true });
      await master.focus();
      await master.press("PageDown");
      // A bad state keeps the last good level in the Grand Master: its fault in Execute shows that the desk took the reply.
      const took = async () => (readers.includes("Execute") ? (await executeOf(page).getByRole("alert").count()) === 1 : (await master.getAttribute("aria-valuenow")) === "90");
      await expect.poll(async () => errors.length > 0 || desk.closed() > 0 || (await statusOf(page).textContent()) !== "connected" || (await took())).toBe(true);
      await expectKept(`a bad ${part} makes no error and no new connection`);
      await expectStatusColour(statusOf(page), "neutral", `a bad ${part}`);
      await expectFaultsIn(page, readers, `a bad ${part} shows a fault in ${readers.join(", ") || "no view"} only`);

      // Execute is live: a press stops Cue stack 1 and a second press starts it, with the Grand Master at 90%. Only a desk that takes a good state shows the button pressed or not.
      const stack = buttonOf(page, "Cue stack 1");
      const shows = !readers.includes("Execute");
      await stack.click();
      if (shows) await expect(stack).toHaveAttribute("aria-pressed", "false");
      await expectOutput(ENGINE, { mover: 0, uv: 0 }, `the button of Cue stack 1 stops it after a bad ${part}`);
      await stack.click();
      if (shows) await expect(stack).toHaveAttribute("aria-pressed", "true");
      await expectOutput(ENGINE, { mover: 230, uv: 0 }, `the button of Cue stack 1 starts it after a bad ${part}`);
      await expectKept(`the presses in Execute after a bad ${part} make no error and no new connection`);

      // Each view keeps its last good values. The frame follows the DMX output, except when the frame is the bad part.
      const during = await outputsShown(page);
      expect(withoutFrame(during), `Outputs and Show file keep their last good values after a bad ${part}`).toEqual(withoutFrame(before));
      if (shows) expect(during.frame, `the frame after a bad ${part}`).toBe(part === "frame" ? before.frame : "1/6 230 · 1/14 230 · 1/21 5");
      await expectLamp(page.getByTestId("outputs").getByRole("listitem"), true, `the output that runs, after a bad ${part}`);

      // The replies are good again. A press stops Cue stack 1: the fault goes, and the views show the good values.
      desk.repair();
      await useLayout(page, "Show");
      await stack.click();
      await expect(stack).toHaveAttribute("aria-pressed", "false");
      await expectOutput(ENGINE, { mover: 0, uv: 0 }, `the button of Cue stack 1 stops it after a good ${part}`);
      await expectKept(`a good ${part} makes no error and no new connection`);
      await expectFaultsIn(page, [], `a good ${part} removes the fault`);
      const after = await outputsShown(page);
      expect(withoutFrame(after), `Outputs and Show file show the good values after a good ${part}`).toEqual(withoutFrame(before));
      expect(after.frame, `the frame after a good ${part}`).toBe("1/21 5");
    } finally {
      await widget.unplug();
    }
  });
}
