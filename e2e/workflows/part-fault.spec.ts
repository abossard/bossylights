import { expect, test } from "../engine";
import type { Locator, Page } from "@playwright/test";
import { createSocket } from "node:dgram";
import { query, send, sent } from "../api";
import { LAYOUTS, barControls, barOf, expectLamp, expectStatusColour, toolsOf, useLayout } from "../layout";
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
 * then the desk did not take the reply of the engine. `gone()` is true when the desk threw an error or lost the connection: the test continues then too. The checks after it read the desk at once.
 */
async function grandMasterDown(page: Page, percent: number, gone: () => boolean = () => false) {
  const master = (await barControls(page)).getByRole("slider", { name: "Grand Master", exact: true });
  await master.focus();
  await master.press("PageDown");
  await expect.poll(async () => gone() || (await statusOf(page).textContent()) !== "connected" || (await master.getAttribute("aria-valuenow")) === String(percent)).toBe(true);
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
 * `picture(part, value)` sends a `Picture` reply to the desk now: the picture of the engine, with the bad `value` in place of `part`. `opened()` and `closed()` count the connections that the desk opened and closed.
 */
async function between(page: Page, engine: string) {
  let next: { part: string; value: unknown; level: number } | undefined;
  let part: string | undefined;
  let toDesk: ((text: string) => void) | undefined;
  let opened = 0;
  let closed = 0;
  const seen: Array<{ level: number; value: unknown }> = [];
  await page.routeWebSocket(`ws://${engine}/api`, (desk) => {
    opened += 1;
    toDesk = (text) => desk.send(text);
    desk.onClose(() => {
      closed += 1;
    });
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
    picture: async (spoiled: string, value: unknown) => {
      part = spoiled;
      toDesk?.(JSON.stringify({ Picture: { ...(await query(engine)), [spoiled]: value } }));
    },
    partsAt: (level: number) => seen.filter((each) => each.level === level).map((each) => each.value),
    opened: () => opened,
    closed: () => closed,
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
 * In each layout, each view that shows has one fault when it is in `readers`, and none when it is not. The bar is a place of its own, "Bar": it shows in each layout.
 * The page has no fault outside these places. Then the layout Show shows again.
 * The reads do not wait: the test waits for the bad reply first.
 */
async function expectFaultsIn(page: Page, readers: string[], why: string) {
  for (const layout of LAYOUTS) {
    await useLayout(page, layout);
    const faults: Record<string, number> = { Bar: await barOf(page).getByRole("alert").count() };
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

const programmerOf = (page: Page) => page.getByRole("region", { name: "Programmer", exact: true });
const patchOf = (page: Page) => page.getByRole("region", { name: "Patch", exact: true });
const whyOf = (page: Page) => page.getByRole("region", { name: "Why", exact: true });
const mastersOf = (page: Page) => page.getByRole("region", { name: "Masters", exact: true });
const runningOf = (page: Page) => page.getByRole("region", { name: "Running", exact: true });
const layoutButtonsOf = (page: Page) => barOf(page).getByRole("group", { name: "Layouts", exact: true }).locator("button[aria-pressed]");
const fixturesOf = (page: Page) => programmerOf(page).getByRole("group", { name: "Fixtures", exact: true });
const groupsOf = (page: Page) => programmerOf(page).getByRole("group", { name: "Groups", exact: true });
const namesIn = (page: Page, group: "Fixtures" | "Colour palettes" | "Position palettes") => programmerOf(page).getByRole("group", { name: group, exact: true }).getByRole("button");

/** What the operator reads in the desk: Execute, Running and Masters in the layout Show, the Programmer, Patch and Why, and the layout buttons of the bar. The engine orders the groups, the palettes and the masters, so the lists of these are sorted. */
async function readDesk(page: Page) {
  await useLayout(page, "Show");
  const masters = mastersOf(page);
  const show = {
    buttons: await executeOf(page).getByRole("grid").getByRole("button").evaluateAll((all) => all.map((button) => ({ name: (button as HTMLElement).innerText, pressed: button.getAttribute("aria-pressed") }))),
    running: await runningOf(page).getByRole("listitem").evaluateAll((all) => all.map((item) => item.firstElementChild?.textContent ?? "")),
    masters: (await masters.getByRole("slider").evaluateAll((all) => all.map((fader) => `${fader.getAttribute("aria-label")} ${fader.getAttribute("aria-valuenow")}`))).sort(),
    groups: (await masters.getByRole("radiogroup", { name: "Group", exact: true }).getByRole("radio").allInnerTexts()).sort(),
  };
  await useLayout(page, "Programmer");
  const programmer = {
    fixtures: await namesIn(page, "Fixtures").allInnerTexts(),
    groups: (await groupsOf(page).getByRole("button").allInnerTexts()).filter((name) => !name.startsWith("Store group")).sort(),
    colours: (await namesIn(page, "Colour palettes").allInnerTexts()).sort(),
    positions: (await namesIn(page, "Position palettes").allInnerTexts()).sort(),
    grid: await programmerOf(page).getByRole("gridcell").evaluateAll((cells) => cells.map((cell) => cell.getAttribute("data-fixture") ?? "")),
    faders: await programmerOf(page).getByRole("slider").evaluateAll((all) => all.map((fader) => `${fader.getAttribute("aria-label")} ${fader.getAttribute("aria-valuenow")}`)),
    usedBy: await programmerOf(page).getByRole("region", { name: "Used by Warm", exact: true }).getByRole("listitem").allInnerTexts(),
  };
  await useLayout(page, "Patch");
  const options = patchOf(page).getByRole("region", { name: "Options of Mover", exact: true });
  const patch = {
    list: await patchOf(page).locator(".patch-list li").allInnerTexts(),
    exclusions: await options.getByRole("button", { name: /^Exclude from/ }).evaluateAll((all) => all.map((button) => `${(button as HTMLElement).innerText} ${button.getAttribute("aria-pressed")}`)),
    curve: await options.getByRole("radiogroup", { name: "Dimmer curve", exact: true }).getByRole("radio", { checked: true }).allInnerTexts(),
    maximum: await options.getByLabel("Maximum intensity", { exact: true }).inputValue(),
  };
  const why = await whyOf(page).locator("dt, dd").allInnerTexts();
  const bar = await layoutButtonsOf(page).allInnerTexts();
  await useLayout(page, "Show");
  return { show, programmer, patch, why, bar };
}

type Desk = Awaited<ReturnType<typeof readDesk>>;

/** Presses the fader `name` to its end, and waits until it shows its most. */
async function toEnd(page: Page, name: string) {
  const fader = programmerOf(page).getByRole("slider", { name, exact: true });
  await fader.focus();
  await fader.press("End");
  await expect(fader).toHaveAttribute("aria-valuenow", (await fader.getAttribute("aria-valuemax")) ?? "");
}

/** Types `name` in `field` of the Programmer, presses `store`, and waits until the button `name` shows in `group`. */
async function storeAs(page: Page, field: "Group name" | "Palette name", store: string, name: string, group: Locator) {
  const programmer = programmerOf(page);
  await programmer.getByLabel(field, { exact: true }).fill(name);
  await programmer.getByRole("button", { name: store, exact: true }).click();
  await expect(group.getByRole("button", { name, exact: true })).toHaveCount(1);
}

/**
 * The rig for each part. The Mover holds Red and its Pan at the end, and the operator stores them as the colour palette Warm and the position palette Center.
 * Cue stack 1 plays the Mover at full intensity with Warm. The groups Back (the UV wash) and Front (the Mover and the UV wash) have a grid, and Front has a group master.
 * The Mover holds Red and Pan again, and the group Front is selected, so its grid shows. Patch shows channel 1/6 with the options of the Mover, and Why shows it.
 * The stored layout 6 is in the bar. In the Programmer, Used by shows the list of Warm.
 */
async function rig(page: Page) {
  await useLayout(page, "Programmer");
  const mover = fixturesOf(page).getByRole("button", { name: "Mover", exact: true });
  const uvWash = fixturesOf(page).getByRole("button", { name: "UV wash", exact: true });
  await toggle(mover, true);
  await toEnd(page, "Red");
  await toEnd(page, "Pan");
  await storeAs(page, "Palette name", "Store colour palette", "Warm", programmerOf(page).getByRole("group", { name: "Colour palettes", exact: true }));
  await storeAs(page, "Palette name", "Store position palette", "Center", programmerOf(page).getByRole("group", { name: "Position palettes", exact: true }));
  await toEnd(page, "Intensity");
  await namesIn(page, "Colour palettes").filter({ hasText: /^Warm$/ }).click();
  await programmerOf(page).getByRole("button", { name: "Record", exact: true }).click();
  await useLayout(page, "Show");
  await expect(buttonOf(page, "Cue stack 1")).toHaveAttribute("aria-pressed", "true");

  await useLayout(page, "Programmer");
  await toggle(uvWash, true);
  await storeAs(page, "Group name", "Store group", "Back", groupsOf(page));
  await toggle(uvWash, false);
  await toggle(mover, true);
  await toggle(uvWash, true);
  await storeAs(page, "Group name", "Store group", "Front", groupsOf(page));
  await toggle(mover, false);
  await toggle(uvWash, false);
  await toggle(mover, true);
  await toEnd(page, "Red");
  await toEnd(page, "Pan");
  await groupsOf(page).getByRole("button", { name: "Front", exact: true }).click();
  await expect(programmerOf(page).getByRole("grid", { name: "Front", exact: true })).toHaveCount(1);

  await useLayout(page, "Show");
  await mastersOf(page).getByRole("radiogroup", { name: "Group", exact: true }).getByRole("radio", { name: "Front", exact: true }).click();
  await mastersOf(page).getByRole("button", { name: "Add group master", exact: true }).click();
  await expect(mastersOf(page).getByRole("slider", { name: "Group master of Front", exact: true })).toHaveAttribute("aria-valuenow", "100");

  await useLayout(page, "Patch");
  await patchOf(page).locator('[data-channel="1/6"]').click();
  await patchOf(page).getByRole("button", { name: "Fixture options", exact: true }).click();
  await expect(patchOf(page).getByRole("region", { name: "Options of Mover", exact: true })).toHaveCount(1);
  await expect(whyOf(page).locator("dd", { hasText: "Cue stack 1" })).toHaveCount(1);

  await useLayout(page, "Show");
  await barOf(page).getByRole("button", { name: "+", exact: true }).click();
  await expect(barOf(page).getByRole("button", { name: "6", exact: true })).toHaveCount(1);
  await useLayout(page, "Show");

  await useLayout(page, "Programmer");
  await toggle(programmerOf(page).getByRole("button", { name: "Used by", exact: true }), true);
  await namesIn(page, "Colour palettes").filter({ hasText: /^Warm$/ }).click();
  await expect(programmerOf(page).getByRole("region", { name: "Used by Warm", exact: true })).toHaveCount(1);
  await useLayout(page, "Show");
}

/** The dimmer channels of the output: the Mover on 1/6 and 1/14, and the UV wash on 1/27. The colour and position channels of the Mover change with the programmer, so the test does not read them. */
const expectDimmers = (engine: string, mover: number, uv: number, why: string) =>
  expect.poll(async () => { const { spot, wash, uv: at27 } = await levels(engine); return { spot, wash, uv: at27 }; }, { message: why }).toEqual({ spot: mover, wash: mover, uv });

/** A part of the rig and the programmer: the views that read it, what the engine sends when the part does not change, the press that makes the engine send a good value, and what the desk shows then. */
interface Good {
  readers: string[];
  quiet: unknown;
  /** The UV wash at the Grand Master at 70% after the good value. */
  uv: number;
  press: (page: Page) => Promise<void>;
  after: (before: Desk) => Desk;
}

const sorted = (names: string[]) => [...names].sort();
const addGroup = (before: Desk, name: string): Desk => ({ ...before, show: { ...before.show, groups: sorted([...before.show.groups, name]) }, programmer: { ...before.programmer, groups: sorted([...before.programmer.groups, name]) } });

/**
 * The 8 parts, the views that read each (A 114), and one press for each that makes the engine send a good value of it:
 * - patch: Exclude from Blackout in the options of the Mover.
 * - groups: Store group "Side" with the selection of Front.
 * - group_masters: Add group master for Back, at 100%.
 * - palettes and position_palettes: Store colour palette "Xenon", Store position palette "Side".
 * - lights: Release in the bar. The Programmer shows each fader at 0.
 * - looks: Record in the Programmer with the UV wash at full. Cue stack 2 plays it, and the programmer is released.
 * - layouts: "+" in the bar adds the layout 7.
 */
const GOOD = {
  patch: {
    readers: ["Patch", "Programmer", "Why"],
    quiet: null,
    uv: 0,
    press: async (page) => {
      await useLayout(page, "Patch");
      await toggle(patchOf(page).getByRole("region", { name: "Options of Mover", exact: true }).getByRole("button", { name: "Exclude from Blackout", exact: true }), true);
    },
    after: (before) => ({ ...before, patch: { ...before.patch, exclusions: before.patch.exclusions.map((line) => (line.startsWith("Exclude from Blackout") ? "Exclude from Blackout true" : line)) } }),
  },
  groups: {
    readers: ["Programmer", "Masters"],
    quiet: null,
    uv: 0,
    press: async (page) => {
      await useLayout(page, "Programmer");
      await storeAs(page, "Group name", "Store group", "Side", groupsOf(page));
    },
    after: (before) => addGroup(before, "Side"),
  },
  group_masters: {
    readers: ["Masters"],
    quiet: null,
    uv: 0,
    press: async (page) => {
      await useLayout(page, "Show");
      await mastersOf(page).getByRole("radiogroup", { name: "Group", exact: true }).getByRole("radio", { name: "Back", exact: true }).click();
      await mastersOf(page).getByRole("button", { name: "Add group master", exact: true }).click();
      await expect(mastersOf(page).getByRole("slider", { name: "Group master of Back", exact: true })).toHaveAttribute("aria-valuenow", "100");
    },
    after: (before) => ({ ...before, show: { ...before.show, masters: sorted([...before.show.masters, "Group master of Back 100"]) } }),
  },
  palettes: {
    readers: ["Programmer"],
    quiet: null,
    uv: 0,
    press: async (page) => {
      await useLayout(page, "Programmer");
      await storeAs(page, "Palette name", "Store colour palette", "Xenon", programmerOf(page).getByRole("group", { name: "Colour palettes", exact: true }));
    },
    after: (before) => ({ ...before, programmer: { ...before.programmer, colours: sorted([...before.programmer.colours, "Xenon"]) } }),
  },
  position_palettes: {
    readers: ["Programmer"],
    quiet: null,
    uv: 0,
    press: async (page) => {
      await useLayout(page, "Programmer");
      await storeAs(page, "Palette name", "Store position palette", "Side", programmerOf(page).getByRole("group", { name: "Position palettes", exact: true }));
    },
    after: (before) => ({ ...before, programmer: { ...before.programmer, positions: sorted([...before.programmer.positions, "Side"]) } }),
  },
  lights: {
    readers: ["Programmer"],
    quiet: [],
    uv: 0,
    press: async (page) => {
      await useLayout(page, "Programmer");
      await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
      await expect(programmerOf(page).getByRole("slider", { name: "Red", exact: true })).toHaveAttribute("aria-valuenow", "0");
    },
    after: (before) => ({ ...before, programmer: { ...before.programmer, faders: before.programmer.faders.map((fader) => `${fader.slice(0, fader.lastIndexOf(" "))} 0`) } }),
  },
  looks: {
    readers: ["Execute", "Running", "Programmer", "Why"],
    quiet: null,
    uv: 179,
    press: async (page) => {
      await useLayout(page, "Programmer");
      await groupsOf(page).getByRole("button", { name: "Front", exact: true }).click();
      await toggle(fixturesOf(page).getByRole("button", { name: "UV wash", exact: true }), true);
      await toEnd(page, "Intensity");
      await programmerOf(page).getByRole("button", { name: "Record", exact: true }).click();
      await useLayout(page, "Show");
      await expect(buttonOf(page, "Cue stack 2")).toHaveAttribute("aria-pressed", "true");
    },
    after: (before) => ({
      ...before,
      show: { ...before.show, buttons: [...before.show.buttons, { name: "Cue stack 2", pressed: "true" }], running: [...before.show.running, "Cue stack 2"] },
      programmer: { ...before.programmer, faders: ["Intensity 0"] },
    }),
  },
  layouts: {
    readers: ["Bar"],
    quiet: null,
    uv: 0,
    press: async (page) => {
      await useLayout(page, "Show");
      await barOf(page).getByRole("button", { name: "+", exact: true }).click();
      await expect(barOf(page).getByRole("button", { name: "7", exact: true })).toHaveCount(1);
    },
    after: (before) => ({ ...before, bar: [...before.bar, "7"] }),
  },
} satisfies Record<string, Good>;

type Now = Awaited<ReturnType<typeof query>>;

/**
 * Each part of the rig and the programmer, and a bad value of it. The value is the good part of the engine with one change, or a value of another kind.
 * A desk that does not take the bad part on its own throws an error, loses the connection, or shows a value that no engine sends: a number that is "NaN", an empty button, one fixture in place of nine, or a blank layout.
 * `via` is "Picture" for a bad part in a `Picture` reply after the first: the desk has a picture, so it keeps the last good value (A 113).
 */
const PROGRAMMER_PARTS: Array<{ part: keyof typeof GOOD; bad: string; value: (now: Now) => unknown; via?: "Picture" }> = [
  { part: "patch", bad: "a text", value: () => "bad" },
  { part: "patch", bad: "a fixture with no options", value: (now) => now.patch.map((fixture, at) => (at === 0 ? { ...fixture, options: null } : fixture)) },
  { part: "patch", bad: "one fixture at universe 0 with a number as its name", value: (now) => [{ ...now.patch[0], universe: 0, name: 42 }] },
  { part: "patch", bad: "a text", value: () => "bad", via: "Picture" },
  { part: "groups", bad: "a text", value: () => "bad" },
  { part: "groups", bad: "a grid of 1e12 columns", value: (now) => now.groups.map((group) => ({ ...group, grid: { ...group.grid, columns: 1e12 } })) },
  { part: "group_masters", bad: "a text", value: () => "bad" },
  { part: "group_masters", bad: "a level that is a text", value: (now) => now.group_masters.map((master) => ({ ...master, level: "bad" })) },
  { part: "palettes", bad: "a text", value: () => "bad" },
  { part: "position_palettes", bad: "a text", value: () => "bad" },
  { part: "lights", bad: "null", value: () => null },
  { part: "lights", bad: "an intensity that is a text", value: () => [{ light: 1, intensity: "bad", colour: null, position: null }] },
  { part: "looks", bad: "a list with a text", value: () => ["Blue"] },
  { part: "looks", bad: "a cue with an entry that is null", value: (now) => now.looks.map((look) => ("cue" in look ? { ...look, cue: { ...look.cue, entries: [null] } } : look)) },
  { part: "looks", bad: "a list with a text", value: () => ["Blue"], via: "Picture" },
  { part: "layouts", bad: "a layout with no regions", value: () => [{ name: "X" }] },
  { part: "layouts", bad: "a layout with 0 columns and a view that does not exist", value: () => [{ name: "6", columns: 0, rows: 0, regions: [{ view: "Bogus", at: [0, 0, -1, 0] }] }] },
  { part: "layouts", bad: "a layout with no regions", value: () => [{ name: "X" }], via: "Picture" },
];

// PROGRAMMER-PART-FAULT (FR10.1, DP10.1, A 114): the desk checks each part of the rig and the programmer on its own: patch, groups, group_masters, palettes, position_palettes, lights, looks and layouts.
// The garage rig has the colour palette Warm, the position palette Center, the groups Back and Front, the group master of Front, Cue stack 1 with the Mover at full, the stored layout 6, and a Mover that holds Red and its Pan.
// A reply of the engine brings a bad part, with the Grand Master at 90%. The desk throws no error, keeps its one connection, and the status stays connected. Each view that reads the part shows one fault, and no other view and no other place shows one.
// Each view keeps its last good values. The Grand Master sets the DMX output (230 on the Mover), and a press on the button of Cue stack 1 stops it (the Mover goes to 0) and starts it again.
// The next reply has no new value of the part (null, or an empty list for the lights), with the Grand Master at 80%: the fault stays, the views keep their last good values, and the Mover gets 204.
// Then a press makes the engine send a good value of the part: the fault goes, the views show the good values, and the Grand Master at 70% gives 179. A press on the button of Cue stack 1 stops it.
for (const { part, bad, value, via } of PROGRAMMER_PARTS) {
  const { readers, quiet, uv, press, after } = GOOD[part];
  const where = via === undefined ? "in a reply of the engine" : "in a reply of the engine after the first";
  test(`a bad ${part} (${bad}) ${where} shows a fault in ${readers.join(", ")} only: no error, the status stays connected, each view keeps its last good values, the Grand Master and Execute set the DMX output, and a good ${part} removes the fault`, { tag: ["@PROGRAMMER-PART-FAULT"] }, async ({ page, engine: ENGINE }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const udp = createSocket("udp4");
    await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
    try {
      const desk = await between(page, ENGINE);
      await page.goto(`/?engine=ws://${ENGINE}/api`);
      await expect(statusOf(page)).toHaveText("connected");
      /** The desk has no error, its one connection, and the status connected. The reads do not wait. */
      const expectKept = async (why: string) => expect({ errors, opened: desk.opened(), closed: desk.closed(), status: await statusOf(page).textContent() }, why).toEqual({ errors: [], opened: 1, closed: 0, status: "connected" });
      const gone = () => errors.length > 0 || desk.closed() > 0;

      // The output of OUT-DDP, set before the item. Then the rig.
      expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: `127.0.0.1:${udp.address().port}`, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: null } })).toBe("Accepted");
      await rig(page);
      await expectDimmers(ENGINE, 255, 0, "Cue stack 1 plays the Mover at full");
      expect(await page.getByRole("alert").count(), "no fault before the bad part").toBe(0);
      const before = await readDesk(page);
      expect(before.programmer, "the Programmer before the bad part").toMatchObject({ groups: ["Back", "Front"], colours: ["Warm"], positions: ["Center"], grid: ["Mover", "UV wash"], usedBy: ["Cue stack 1, Cue 1"] });
      expect(before.programmer.faders.filter((fader) => /^(Red|Pan) /.test(fader)).map((fader) => fader.replace(/\d+$/, "n")), "the Mover holds Red and Pan").toEqual(["Pan n", "Red n"]);
      expect(before.programmer.faders.find((fader) => fader.startsWith("Red")), "Red is at full").toBe("Red 100");
      expect(before.show, "Execute, Running and Masters before the bad part").toMatchObject({ buttons: [{ name: "Cue stack 1", pressed: "true" }], running: ["Cue stack 1"], masters: ["Group master of Front 100"], groups: ["Back", "Front"] });
      expect(before.why, "Why shows channel 1/6").toEqual(expect.arrayContaining(["Channel", "1/6", "Fixture", "Mover", "Cue stack", "Cue stack 1"]));
      expect(before.bar, "the bar has the layout 6").toContain("6");

      // A bad part: a reply with the Grand Master at 90% brings it, or a `Picture` reply comes before the next reply.
      const bad = value(await query(ENGINE));
      if (via === "Picture") await desk.picture(part, bad);
      else desk.spoil(part, bad, 230);
      await grandMasterDown(page, 90, gone);
      await expectKept(`a bad ${part} makes no error and no new connection`);
      await expectStatusColour(statusOf(page), "neutral", `a bad ${part}`);
      await expectFaultsIn(page, readers, `a bad ${part} shows a fault in ${readers.join(", ")} only`);
      expect(await readDesk(page), `each view keeps its last good values after a bad ${part}`).toEqual(before);
      await expectDimmers(ENGINE, 230, 0, `the Grand Master at 90% sets the DMX output after a bad ${part}`);

      // Execute is live: a press stops Cue stack 1, and a second press starts it.
      const stack = buttonOf(page, "Cue stack 1");
      await stack.click();
      await expect(stack).toHaveAttribute("aria-pressed", "false");
      await expectDimmers(ENGINE, 0, 0, `the button of Cue stack 1 stops it after a bad ${part}`);
      await stack.click();
      await expect(stack).toHaveAttribute("aria-pressed", "true");
      await expectDimmers(ENGINE, 230, 0, `the button of Cue stack 1 starts it after a bad ${part}`);

      // The next reply has no new value of the part, with the Grand Master at 80%. The fault stays, and the views keep the last good values.
      await grandMasterDown(page, 80, gone);
      expect(new Set(desk.partsAt(204).map((each) => JSON.stringify(each))), `the reply with the Grand Master at 80% has no new ${part}`).toEqual(new Set([JSON.stringify(quiet)]));
      await expectKept(`a reply with no new ${part} makes no error and no new connection`);
      await expectFaultsIn(page, readers, `a reply with no new ${part} does not remove the fault`);
      expect(await readDesk(page), `each view keeps its last good values after a reply with no new ${part}`).toEqual(before);
      await expectDimmers(ENGINE, 204, 0, `the Grand Master at 80% sets the DMX output with the fault of ${part}`);

      // The engine sends a good value of the part. The next reply, with the Grand Master at 70%, finds the fault gone and the good values in the views.
      await press(page);
      await grandMasterDown(page, 70, gone);
      await expectKept(`a good ${part} makes no error and no new connection`);
      await expectFaultsIn(page, [], `a good ${part} removes the fault`);
      expect(await readDesk(page), `the views show the good ${part}`).toEqual(after(before));
      await expectDimmers(ENGINE, 179, uv, `the Grand Master at 70% sets the DMX output after a good ${part}`);

      // Execute works with the good values: a press on the button of Cue stack 1 stops it.
      await useLayout(page, "Show");
      await stack.click();
      await expect(stack).toHaveAttribute("aria-pressed", "false");
      await expectDimmers(ENGINE, 0, uv, `the button of Cue stack 1 stops it after a good ${part}`);
    } finally {
      udp.close();
    }
  });
}
