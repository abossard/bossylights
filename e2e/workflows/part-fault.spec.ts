import { expect, GARAGE, test } from "../engine";
import type { Locator, Page } from "@playwright/test";
import { createSocket } from "node:dgram";
import { EventEmitter } from "node:events";
import { copyFileSync } from "node:fs";
import type { Command, StoredLayout } from "../../ui/src/engine-api.ts";
import { type Connection, connect, framePeriod, query, request, send, sent } from "../api";
import { expectPlace, showTab } from "../cue-stacks";
import { editRoom, typeX } from "../draws-3d";
import { LAYOUTS, attributesOf, barControls, barOf, channelOf, expectDeskEdge, expectLamp, expectStatusColour, programmerOf, selectFixture, setChannels, showAttribute, showFader, showLayout, showMasters, toolsOf, useLayout } from "../layout";
import { plugWidget } from "../widget";
import { afterEmitted, afterRequests, failsAtNextPicture, loadedAgain, settled, untilPage } from "../settled";

/** The event `fault`: a page threw an error, or a connection of a desk closed. A test that waits for a desk reads the desk after the page changes, and after this event. */
const faults = new EventEmitter();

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
const expectOutput = (engine: string, output: Output, why: string) => afterRequests(() => levels(engine), { message: why }).toEqual(levelsOf(output));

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
  const programmer = programmerOf(page);
  await selectFixture(programmer.getByRole("button", { name: fixture, exact: true }));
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
  await untilPage(page, async () => gone() || (await statusOf(page).textContent()) !== "connected" || (await master.getAttribute("aria-valuenow")) === String(percent), [faults, "fault"]);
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
    defaultFadeOut: await valuesOf(page.getByLabel("Default Fade out", { exact: true })),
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
  { part: "buttons", bad: (look) => [{ stack: look }], good: "Record" },
  { part: "pages", bad: () => 0, good: "Record" },
  { part: "locked", bad: () => "yes", good: "Lock" },
  { part: "priorities", bad: (look) => [{ stack: look, priority: "Highest" }], good: "Record" },
  { part: "fade_outs", bad: (look) => [{ stack: look, seconds: "2" }], good: "Record" },
  { part: "solo_groups", bad: (look) => [{ stack: look, group: 7 }], good: "Record" },
  { part: "chase_orders", bad: (look) => [{ stack: look, order: "Sideways" }], good: "Record" },
  { part: "timings", bad: (look) => [{ stack: look, timing: "Steps" }], good: "Record" },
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
      const look = (await query(ENGINE)).cues.find((each) => each.name === "Cue stack 1")?.stack ?? 0;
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
const VIEWS = ["Masters", "Execute", "Running", "Outputs", "Show file", "Patch", "Why", "Programmer", "Attribute", "Fixture selection", "Visualizer"];

const outputsOf = (page: Page) => page.getByRole("region", { name: "Outputs", exact: true });
const showFileOf = (page: Page) => page.getByRole("region", { name: "Show file", exact: true });

/**
 * The connection of the desk to the engine goes through the test. `corrupt(change)` changes each `Changed` reply that goes to the desk from now on, until `repair()`.
 * `first(change)` changes the first `Picture` reply that goes to the desk after the call. `picture(part)` sends a `Picture` reply to the desk: the picture of the engine now, with `part` in place of its own.
 * `hold()` keeps the next `Picture` reply and each reply after it, and gives the function that sends them to the desk.
 * `opened()` and `closed()` count the connections that the desk opened and closed.
 */
async function through(page: Page, engine: string) {
  let change: ((changed: Changed) => void) | undefined;
  let beginning: ((picture: Changed) => void) | undefined;
  let toDesk: ((text: string) => void) | undefined;
  let held: Array<() => void> | undefined;
  let opened = 0;
  let closed = 0;
  await page.routeWebSocket(`ws://${engine}/api`, (desk) => {
    opened += 1;
    const server = desk.connectToServer();
    toDesk = (text) => desk.send(text);
    desk.onClose(() => {
      closed += 1;
      faults.emit("fault");
    });
    const deliver = (message: string | Buffer) => {
      const reply: unknown = JSON.parse(String(message));
      if (typeof reply === "object" && reply !== null && "Picture" in reply && beginning !== undefined) {
        beginning(reply.Picture as Changed);
        beginning = undefined;
        return desk.send(JSON.stringify(reply));
      }
      if (change === undefined || typeof reply !== "object" || reply === null || !("Changed" in reply)) return desk.send(message);
      change(reply.Changed as Changed);
      desk.send(JSON.stringify(reply));
    };
    server.onMessage((message) => {
      if (held !== undefined && (held.length > 0 || String(message).startsWith('{"Picture"'))) held.push(() => deliver(message));
      else deliver(message);
    });
  });
  return {
    hold: () => {
      const replies: Array<() => void> = [];
      held = replies;
      return () => {
        held = undefined;
        for (const each of replies) each();
      };
    },
    first: (next: (picture: Changed) => void) => {
      beginning = next;
    },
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
 * In each layout, and in Show with Masters, each view that shows has one fault when it is in `readers`, and none when it is not. The bar is a place of its own, "Bar": it shows in each layout.
 * The page has no fault outside these places. Then the layout Show shows again.
 * The reads do not wait: the test waits for the bad reply first.
 */
async function expectFaultsIn(page: Page, readers: string[], why: string) {
  for (const layout of [...LAYOUTS, "Show with Masters"] as const) {
    await (layout === "Show with Masters" ? showMasters(page) : useLayout(page, layout));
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

/** The lines of the outputs without their Load reading: it is live, and output-lamp.spec.ts checks it. */
const outputLines = async (page: Page) =>
  (await outputsOf(page).getByTestId("outputs").getByRole("listitem").allInnerTexts()).map((line) => line.replace(/\n+Load [^\n]*/, ""));

/** What Outputs and Show file show now, read in the layout Outputs: the lines of the outputs, the kinds that Add output offers, the save status of the show file, and the frame. */
async function outputsShown(page: Page) {
  await useLayout(page, "Outputs");
  const setup = outputsOf(page).getByRole("button", { name: "Add output", exact: true }).locator("..");
  return {
    lines: await outputLines(page),
    kinds: await setup.getByRole("radiogroup", { name: "Output", exact: true }).getByRole("radio").allInnerTexts(),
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
  { part: "frame", bad: "a byte of 300", readers: ["Outputs", "Visualizer"], spoil: { changed: (changed) => void (changed.frame = [[0, 300]]) } },
  { part: "channels", bad: "a value that is a text", readers: [], spoil: { changed: (changed) => void (changed.channels = [{ universe: 1, address: 1, value: "full" }]) } },
  { part: "universes", bad: "a universe that is a text", readers: [], spoil: { picture: { universes: ["bad"] } } },
  { part: "adapters", bad: "a text", readers: ["Outputs"], spoil: { changed: (changed) => void (changed.adapters = "bad") } },
  { part: "adapters", bad: "a count of 1e12", readers: ["Outputs"], spoil: { changed: (changed) => void (changed.adapters = 1e12) } },
  { part: "visualizer_window", bad: "a text", readers: ["Visualizer"], spoil: { changed: (changed) => void (changed.visualizer_window = "bad") } },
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
    page.on("pageerror", (error) => {
      errors.push(error.message);
      faults.emit("fault");
    });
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
      await clock.advance(2 * (await framePeriod(ENGINE)));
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
      await untilPage(page, async () => errors.length > 0 || desk.closed() > 0 || (await statusOf(page).textContent()) !== "connected" || (await took()), [faults, "fault"]);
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

const patchOf = (page: Page) => page.getByRole("region", { name: "Patch", exact: true });
const whyOf = (page: Page) => page.getByRole("region", { name: "Why", exact: true });
const mastersOf = (page: Page) => page.getByRole("region", { name: "Masters", exact: true });
const runningOf = (page: Page) => page.getByRole("region", { name: "Running", exact: true });
const layoutButtonsOf = (page: Page) => barOf(page).getByRole("group", { name: "Layouts", exact: true }).locator("button[aria-pressed]");
const fixturesOf = (page: Page) => programmerOf(page).getByRole("group", { name: "Fixtures", exact: true });
const groupsOf = (page: Page) => programmerOf(page).getByRole("group", { name: "Groups", exact: true });
const namesIn = (page: Page, group: "Fixtures" | "Colour palettes" | "Position palettes") => programmerOf(page).getByRole("group", { name: group, exact: true }).getByRole("button");

/** The names of the buttons, in their order. The button of a group or a fixture also shows its intensity, so its name is the name that a screen reader says. */
const namesOf = (buttons: Locator) => buttons.evaluateAll((all) => all.map((button) => button.getAttribute("aria-label") ?? (button as HTMLElement).innerText));

/** The faders of the Programmer with their values: the operator shows Intensity, then Position, then Colour. */
async function fadersOf(page: Page) {
  const faders: string[] = [];
  for (const attribute of ["Intensity", "Position", "Colour"] as const) {
    await showAttribute(page, attribute);
    faders.push(...(await programmerOf(page).getByRole("slider").evaluateAll((all) => all.map((fader) => `${fader.getAttribute("aria-label")} ${fader.getAttribute("aria-valuenow")}`))));
  }
  return faders;
}

/** What the operator reads in the desk: Execute, Running and Masters in the layout Show, the Programmer, Patch and Why, and the layout buttons of the bar. The engine orders the groups, the palettes and the masters, so the lists of these are sorted. */
async function readDesk(page: Page) {
  await showMasters(page);
  const masters = mastersOf(page);
  const show = {
    buttons: await executeOf(page).getByRole("grid").getByRole("button").evaluateAll((all) => all.map((button) => ({ name: (button as HTMLElement).innerText, pressed: button.getAttribute("aria-pressed") }))),
    running: await runningOf(page).getByRole("listitem").evaluateAll((all) => all.map((item) => item.firstElementChild?.textContent ?? "")),
    masters: (await masters.getByRole("slider").evaluateAll((all) => all.map((fader) => `${fader.getAttribute("aria-label")} ${fader.getAttribute("aria-valuenow")}`))).sort(),
    groups: (await masters.getByRole("radiogroup", { name: "Group", exact: true }).getByRole("radio").allInnerTexts()).sort(),
  };
  await showAttribute(page, "Palettes");
  const programmer = {
    fixtures: await namesOf(namesIn(page, "Fixtures")),
    groups: (await namesOf(groupsOf(page).getByRole("button"))).sort(),
    colours: (await namesIn(page, "Colour palettes").allInnerTexts()).sort(),
    positions: (await namesIn(page, "Position palettes").allInnerTexts()).sort(),
    grid: await programmerOf(page).getByRole("gridcell").allTextContents(),
    usedBy: await programmerOf(page).getByRole("region", { name: "Used by Warm", exact: true }).getByRole("listitem").allInnerTexts(),
    faders: await fadersOf(page),
  };
  await useLayout(page, "Patch");
  const options = patchOf(page).getByRole("region", { name: "Options of Mover", exact: true });
  const patch = {
    list: await patchOf(page).getByRole("listitem").filter({ hasText: /^\d+: / }).allInnerTexts(),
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
  await showFader(page, name);
  const fader = programmerOf(page).getByRole("slider", { name, exact: true });
  await fader.focus();
  await fader.press("End");
  await expect(fader).toHaveAttribute("aria-valuenow", (await fader.getAttribute("aria-valuemax")) ?? "");
}

/** Types `name` in `field` of the Programmer, presses `store`, and waits until the button `name` shows in `group`. */
async function storeAs(page: Page, field: "Group name" | "Palette name", store: string, name: string, group: Locator) {
  if (field === "Palette name") await showAttribute(page, "Palettes");
  const programmer = programmerOf(page);
  await programmer.getByLabel(field, { exact: true }).fill(name);
  await programmer.getByRole("button", { name: store, exact: true }).click();
  await expect(group.getByRole("button", { name, exact: true })).toHaveCount(1);
}

/**
 * The rig for each part. The Mover holds Red and its Pan at the end, and the operator stores them as the colour palette Warm and the position palette Center.
 * Cue stack 1 plays the Mover at full intensity with Warm. The groups Back (the UV wash) and Front (the Mover and the UV wash) have a grid, and Front has a group master.
 * The Mover holds Red and Pan again, and the group Front is selected, so its grid shows. Patch shows channel 1/6 with the options of the Mover, and Why shows it.
 * The stored layout 8 is in the bar. In the Programmer, Used by shows the list of Warm.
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
  await showAttribute(page, "Palettes");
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

  await showMasters(page);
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
  await expect(barOf(page).getByRole("button", { name: "8", exact: true })).toHaveCount(1);
  await useLayout(page, "Show");

  await showAttribute(page, "Palettes");
  await toggle(programmerOf(page).getByRole("button", { name: "Used by", exact: true }), true);
  await namesIn(page, "Colour palettes").filter({ hasText: /^Warm$/ }).click();
  await expect(programmerOf(page).getByRole("region", { name: "Used by Warm", exact: true })).toHaveCount(1);
  await useLayout(page, "Show");
}

/** The dimmer channels of the output: the Mover on 1/6 and 1/14, and the UV wash on 1/27. The colour and position channels of the Mover change with the programmer, so the test does not read them. */
const expectDimmers = (engine: string, mover: number, uv: number, why: string) =>
  afterRequests(async () => { const { spot, wash, uv: at27 } = await levels(engine); return { spot, wash, uv: at27 }; }, { message: why }).toEqual({ spot: mover, wash: mover, uv });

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
 * The 10 parts, the views that read each (A 114), and one press for each that makes the engine send a good value of it:
 * - patch: Exclude from Blackout in the options of the Mover.
 * - groups: Store group "Side" with the selection of Front.
 * - group_masters: Add group master for Back, at 100%.
 * - palettes and position_palettes: Store colour palette "Xenon", Store position palette "Side".
 * - lights: Release in the bar. Red, Green, Blue and the other parts of the colour go to 0. Intensity, Pan and Tilt keep what the fixtures show from Cue stack 1, which has the Pan of the Mover at the end (ALL-FADERS).
 * - held_channels: channel 5 of the Mover, its speed of pan and tilt, at 90 in Channels.
 * - cues: Record in the Programmer with the UV wash at full. Cue stack 2 plays it, and the programmer is released.
 * - layouts: "+" in the bar adds the layout 8.
 * - room: X of the selected fixtures in the Visualizer, with Edit room (VISUALIZER-ROOM).
 */
const GOOD = {
  patch: {
    readers: ["Patch", "Programmer", "Fixture selection", "Why", "Visualizer"],
    quiet: null,
    uv: 0,
    press: async (page) => {
      await useLayout(page, "Patch");
      await toggle(patchOf(page).getByRole("region", { name: "Options of Mover", exact: true }).getByRole("button", { name: "Exclude from Blackout", exact: true }), true);
    },
    after: (before) => ({ ...before, patch: { ...before.patch, exclusions: before.patch.exclusions.map((line) => (line.startsWith("Exclude from Blackout") ? "Exclude from Blackout true" : line)) } }),
  },
  groups: {
    readers: ["Programmer", "Fixture selection", "Masters", "Visualizer"],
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
      await showMasters(page);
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
    readers: ["Programmer", "Fixture selection"],
    quiet: [],
    uv: 0,
    press: async (page) => {
      await showFader(page, "Red");
      await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
      await expect(programmerOf(page).getByRole("slider", { name: "Red", exact: true })).toHaveAttribute("aria-valuenow", "0");
    },
    after: (before) => ({ ...before, programmer: { ...before.programmer, faders: before.programmer.faders.map((fader) => (/^(Intensity|Pan|Tilt) /.test(fader) ? fader : `${fader.slice(0, fader.lastIndexOf(" "))} 0`)) } }),
  },
  held_channels: {
    readers: ["Programmer", "Fixture selection"],
    quiet: null,
    uv: 0,
    press: async (page) => {
      await setChannels(page, "5", 90);
      await expect(channelOf(page, 5).getByRole("slider")).toHaveAttribute("aria-valuenow", "90");
    },
    after: (before) => before,
  },
  cues: {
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
      await expect(barOf(page).getByRole("button", { name: "9", exact: true })).toHaveCount(1);
    },
    after: (before) => ({ ...before, bar: [...before.bar, "9"] }),
  },
  room: {
    readers: ["Visualizer"],
    quiet: null,
    uv: 0,
    press: async (page) => {
      await useLayout(page, "Stage");
      const view = page.getByRole("region", { name: "Visualizer", exact: true });
      await editRoom(view);
      await typeX(view, "150cm", "1.50 m");
    },
    after: (before) => before,
  },
} satisfies Record<string, Good>;

/** The tag of the part that came with the attribute Channels. */
const channelsTag = (part: string) => (part === "held_channels" ? ["@PROGRAMMER-CHANNELS"] : []);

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
  { part: "held_channels", bad: "a text", value: () => "bad" },
  { part: "held_channels", bad: "a count that is a text", value: () => [{ universe: 1, address: 1, count: "bad" }] },
  { part: "cues", bad: "a list with a text", value: () => ["Blue"] },
  { part: "cues", bad: "a cue with an entry that is null", value: (now) => now.cues.map((look) => ("cue" in look ? { ...look, cue: { ...look.cue, entries: [null] } } : look)) },
  { part: "cues", bad: "a list with a text", value: () => ["Blue"], via: "Picture" },
  { part: "layouts", bad: "a layout with no regions", value: () => [{ name: "X" }] },
  { part: "layouts", bad: "a layout with 0 columns and a view that does not exist", value: () => [{ name: "6", columns: 0, rows: 0, regions: [{ view: "Bogus", at: [0, 0, -1, 0] }] }] },
  { part: "layouts", bad: "a layout with no regions", value: () => [{ name: "X" }], via: "Picture" },
  { part: "room", bad: "a text", value: () => "bad" },
  { part: "room", bad: "a place that is a text", value: ({ room }) => ({ ...room, places: room.places.map((place) => ({ ...place, at: "bad" })) }) },
  { part: "room", bad: "a strip with a length that is a text", value: ({ room }) => ({ ...room, shapes: room.shapes.map((shape) => ({ ...shape, length: "bad" })) }) },
  { part: "room", bad: "a strip with an order that is a text", value: ({ room }) => ({ ...room, shapes: room.shapes.map((shape) => ({ ...shape, order: "bad" })) }) },
  { part: "room", bad: "a text", value: () => "bad", via: "Picture" },
];

// PROGRAMMER-PART-FAULT (FR10.1, DP10.1, A 114): the desk checks each part of the rig and the programmer on its own: patch, groups, group_masters, palettes, position_palettes, lights, held_channels, cues, layouts and room.
// The garage rig has the colour palette Warm, the position palette Center, the groups Back and Front, the group master of Front, Cue stack 1 with the Mover at full, the stored layout 7, and a Mover that holds Red and its Pan.
// A reply of the engine brings a bad part, with the Grand Master at 90%. The desk throws no error, keeps its one connection, and the status stays connected. Each view that reads the part shows one fault, and no other view and no other place shows one.
// Each view keeps its last good values. The Grand Master sets the DMX output (230 on the Mover), and a press on the button of Cue stack 1 stops it (the Mover goes to 0) and starts it again.
// The next reply has no new value of the part (null, or an empty list for the lights), with the Grand Master at 80%: the fault stays, the views keep their last good values, and the Mover gets 204.
// Then a press makes the engine send a good value of the part: the fault goes, the views show the good values, and the Grand Master at 70% gives 179. A press on the button of Cue stack 1 stops it.
for (const { part, bad, value, via } of PROGRAMMER_PARTS) {
  const { readers, quiet, uv, press, after } = GOOD[part];
  const where = via === undefined ? "in a reply of the engine" : "in a reply of the engine after the first";
  test(`a bad ${part} (${bad}) ${where} shows a fault in ${readers.join(", ")} only: no error, the status stays connected, each view keeps its last good values, the Grand Master and Execute set the DMX output, and a good ${part} removes the fault`, { tag: ["@PROGRAMMER-PART-FAULT", "@PROGRAMMER-LAYOUT", ...channelsTag(part)] }, async ({ page, engine: ENGINE }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => {
      errors.push(error.message);
      faults.emit("fault");
    });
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
      expect(before.bar, "the bar has the layout 8").toContain("8");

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

// PROGRAMMER-PART-FAULT for the part `programmer`, which has the selection and the attribute that shows (APC-PROGRAMMER). A press on a fixture or an attribute makes the engine send a good value of it, so the reads of the test press neither.
// The Mover is selected and Position shows. A bad part comes with the Grand Master at 90%, or in a `Picture` reply before it: the views that read it show one fault each, and they keep the selection and the attribute.
// Then a press on the UV wash adds it to the selection, and the fault goes.
for (const { bad, value, via } of [
  { bad: "a text", value: () => "bad", via: "Picture" },
  { bad: "an attribute that does not exist", value: ({ programmer }: Now) => ({ ...programmer, attribute: "Smoke" }) },
]) {
  const readers = ["Programmer", "Attribute", "Fixture selection"];
  test(`a bad programmer (${bad}) ${via === undefined ? "in a reply of the engine" : "in a reply of the engine after the first"} shows a fault in ${readers.join(", ")} only: no error, one connection, the selection and the attribute stay, and the next press on a fixture removes the fault`, { tag: ["@PROGRAMMER-PART-FAULT", "@APC-PROGRAMMER"] }, async ({ page, engine }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => {
      errors.push(error.message);
      faults.emit("fault");
    });
    const desk = await between(page, engine);
    await page.goto(`/?engine=ws://${engine}/api`);
    await expect(statusOf(page)).toHaveText("connected");
    await useLayout(page, "Programmer");
    const [mover, uvWash] = ["Mover", "UV wash"].map((name) => fixturesOf(page).getByRole("button", { name, exact: true }));
    await toggle(mover, true);
    await showAttribute(page, "Position");

    const part = value(await query(engine));
    if (via === "Picture") await desk.picture("programmer", part);
    else desk.spoil("programmer", part, 230);
    await grandMasterDown(page, 90, () => errors.length > 0 || desk.closed() > 0);
    await expectFaultsIn(page, readers, `a bad programmer shows a fault in ${readers.join(", ")} only`);
    await useLayout(page, "Programmer");
    await expect(mover).toHaveAttribute("aria-pressed", "true");
    await expect(uvWash).toHaveAttribute("aria-pressed", "false");
    await expect(attributesOf(page).and(page.getByRole("tab", { selected: true }))).toHaveText("Position");

    await toggle(uvWash, true);
    await expect(mover).toHaveAttribute("aria-pressed", "true");
    await expectFaultsIn(page, [], "a good programmer removes the fault");
    expect({ errors, opened: desk.opened(), closed: desk.closed() }).toEqual({ errors: [], opened: 1, closed: 0 });
  });
}

// FIRST-PICTURE-FAULT (FR10.1, DP10.1, A 113): the first `Picture` reply of the engine has one bad part. The desk has no picture yet, so it has no last good value of that part.
// The engine has a show with a value in each part: Cue stack 1 plays the Mover at full with the colour palette Warm, the groups Back and Front, the group master of Front, the Grand Master at 90%, and more.
// A first desk, with the good first reply, shows the show. A second desk gets the bad part in its first reply. It connects, and its status stays connected. Each view that reads the part shows one fault and no old value,
// and each other view shows what the first desk shows. The views of the second desk set the DMX output: a press on the button of Cue stack 1, the Grand Master, or the Programmer.
// The next replies have no new value of the part: the fault stays. Then the engine sends a good value of the part: the fault goes, and the second desk shows what the first desk shows.

const GRAND_MASTER = (page: Page) => barControls(page).then((bar) => bar.getByRole("slider", { name: "Grand Master", exact: true }));

/** The control `control` is there once, and the desk does not refuse a press on it. One read: a control that goes between two reads would stop the test. */
const pressable = (control: Locator) => control.evaluateAll((controls) => controls.length === 1 && controls[0].getAttribute("aria-disabled") !== "true");

/** A command that the engine takes. */
async function accepts(engine: string | Connection, command: Command) {
  const reply = await send(engine, command);
  expect(typeof reply === "string" ? reply : Object.keys(reply)[0], `the engine takes ${JSON.stringify(command)}`).toMatch(/^(Accepted|Grabbed|Started)$/);
}

/**
 * The show that the engine has before the first desk opens, made with the commands that a second operator sends. Each part has a value that is not the value of a new show:
 * the output 12 on a DDP device, the groups Back and Front, the group master of Front, the colour palette Warm, the position palette Center, Cue stack 1 with the Mover at full and Warm,
 * the Mover that holds Red and its Pan, the stored layout 8, and the Grand Master at 90%. `more(look)` adds the commands of one part, with `look` the number of Cue stack 1. It gives `look`.
 * All commands go through 1 connection: on a busy computer each new connection can wait many seconds.
 */
async function showOf(engine: string, address: string, more: (look: number) => Command[]) {
  const operator = await connect(engine);
  const mover = { Fixture: { fixture: 1 } };
  const uv = { Fixture: { fixture: 3 } };
  for (const command of [
    { SetOutput: { output: OUTPUT, kind: { Ddp: { address, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: null } },
    { SetGroup: { name: "Back", members: [uv] } },
    { SetGroup: { name: "Front", members: [mover, uv] } },
    { AddGroupMaster: { group: "Front" } },
    { SetColourPalette: { name: "Warm", red: 65535, green: 32768, blue: 0 } },
    { SetProperty: { target: mover, value: { Position: { pan: 32768, tilt: 32768 } } } },
    { SetPositionPalette: { name: "Center", members: [mover] } },
    { ReleaseProperty: { target: mover, property: "Position" } },
    { SetIntensity: { target: mover, intensity: 65535 } },
    { ApplyPalette: { target: mover, palette: "Warm", fade: 0 } },
    "Record",
  ] satisfies Command[]) await accepts(operator, command);
  const look = (await query(operator)).cues.find((each) => each.name === "Cue stack 1")?.stack ?? 0;
  expect(look, "Record made Cue stack 1").toBeGreaterThan(0);
  for (const command of [
    { StoreLayout: { name: "8", columns: 12, rows: 8, regions: [{ view: "Execute", at: [1, 1, 9, 8] }, { view: "Running", at: [10, 1, 3, 8] }] } },
    ...more(look),
    { SetColour: { target: mover, red: 65535, green: 0, blue: 0 } },
    { SetProperty: { target: mover, value: { Position: { pan: 32768, tilt: 0 } } } },
    { SetMaster: { level: 230 } },
  ] satisfies Command[]) await accepts(operator, command);
  operator.close();
  return look;
}

/**
 * What the operator reads in a desk that is new: it shows the layout Show with Cue stack options on, and the options of Cue stack 1 when its button is there. Then the Programmer and the Fixture selection with the Mover selected, Patch and Outputs.
 * A view with no value gives an empty list. The reads do not wait. The desk shows the layout Show again.
 */
async function reading(page: Page) {
  await showMasters(page);
  const execute = executeOf(page);
  const stack = buttonOf(page, "Cue stack 1");
  const optionsButton = execute.getByRole("button", { name: "Cue stack options", exact: true });
  const options = page.getByRole("region", { name: "Options of Cue stack 1", exact: true });
  const valuesOf = (field: Locator) => field.evaluateAll((inputs) => inputs.map((input) => (input as HTMLInputElement).value));
  const pickedIn = (name: string) => options.getByRole("radiogroup", { name, exact: true }).getByRole("radio", { checked: true }).allInnerTexts();
  const opens = await pressable(optionsButton);
  if (opens) await optionsButton.click();
  if (opens && (await stack.count()) === 1) await stack.click();
  const masters = mastersOf(page);
  const faders = (region: Locator) => region.getByRole("slider").evaluateAll((all) => all.map((fader) => `${fader.getAttribute("aria-label")} ${fader.getAttribute("aria-valuenow")}`));
  const show = {
    pages: await execute.getByRole("tablist", { name: "Page", exact: true }).getByRole("tab").allInnerTexts(),
    buttons: await execute.getByRole("grid").getByRole("button").evaluateAll((all) => all.map((button) => ({ name: (button as HTMLElement).innerText, pressed: button.getAttribute("aria-pressed") }))),
    lock: await lockOf(page).evaluateAll((all) => all.map((button) => button.getAttribute("aria-pressed"))),
    defaultFadeOut: await valuesOf(page.getByLabel("Default Fade out", { exact: true })),
    priority: await pickedIn("Priority level"),
    fadeOut: await valuesOf(options.getByLabel("Fade out", { exact: true })),
    soloGroup: await valuesOf(options.getByLabel("Solo group", { exact: true })),
    timing: await pickedIn("Timing"),
    order: await pickedIn("Order"),
    running: await runningOf(page).getByRole("listitem").evaluateAll((all) => all.map((item) => item.firstElementChild?.textContent ?? "")),
    masterFaders: (await faders(masters)).sort(),
    masterGroups: (await masters.getByRole("radiogroup", { name: "Group", exact: true }).getByRole("radio").allInnerTexts()).sort(),
    grandMaster: await (await GRAND_MASTER(page)).getAttribute("aria-valuenow"),
  };
  if (opens) await optionsButton.click();

  await useLayout(page, "Programmer");
  const mover = fixturesOf(page).getByRole("button", { name: "Mover", exact: true });
  const picks = (await pressable(mover)) && (await mover.getAttribute("aria-pressed")) !== "true";
  if (picks) await mover.click();
  await showAttribute(page, "Colour");
  if (await pressable(mover)) await expect(programmerOf(page).getByRole("slider", { name: "Red", exact: true })).toHaveCount(1);
  await showAttribute(page, "Palettes");
  const programmer = {
    fixtures: await namesOf(namesIn(page, "Fixtures")),
    groups: (await namesOf(groupsOf(page).getByRole("button"))).sort(),
    held: await namesOf(fixturesOf(page).getByRole("button").filter({ has: page.getByTestId("held") })),
    colours: (await namesIn(page, "Colour palettes").allInnerTexts()).sort(),
    positions: (await namesIn(page, "Position palettes").allInnerTexts()).sort(),
    faders: await fadersOf(page),
  };
  if (picks) await mover.click();

  await useLayout(page, "Patch");
  const patch = await patchOf(page).getByRole("listitem").filter({ hasText: /^\d+: / }).allInnerTexts();

  await useLayout(page, "Outputs");
  const setup = outputsOf(page).getByRole("button", { name: "Add output", exact: true }).locator("..");
  const outputs = {
    lines: await outputLines(page),
    kinds: await setup.getByRole("radiogroup", { name: "Output", exact: true }).getByRole("radio").allInnerTexts(),
    save: await showFileOf(page).getByRole("status").allInnerTexts(),
    frame: await outputsOf(page).getByTestId("frame-lit").allInnerTexts(),
  };
  const layouts = await layoutButtonsOf(page).allInnerTexts();
  await useLayout(page, "Show");
  return { ...show, ...programmer, patch, ...outputs, layouts };
}

type Reading = Awaited<ReturnType<typeof reading>>;

/** The values of `Reading` that each view gives. The Grand Master is in the bar: only a bad `state` changes it. */
const READINGS: Record<string, Array<keyof Reading>> = {
  Execute: ["pages", "buttons", "lock", "defaultFadeOut", "priority", "fadeOut", "soloGroup", "timing", "order"],
  Running: ["running"],
  Masters: ["masterFaders", "masterGroups"],
  Programmer: ["colours", "positions", "faders"],
  "Fixture selection": ["fixtures", "groups", "held"],
  Patch: ["patch"],
  Outputs: ["lines", "kinds", "frame"],
  "Show file": ["save"],
  Bar: ["layouts"],
};

/**
 * The desk shows what `before` shows, in each view that does not read the bad part: those views are live. A view that reads it, or a value in `also`, is free.
 * The value `main` of the view of the part is not the value of `before`: the desk shows no old value.
 */
function expectOtherViews(now: Reading, before: Reading, readers: string[], main: keyof Reading | undefined, also: Array<keyof Reading>, why: string) {
  const free = new Set<keyof Reading>([...readers.flatMap((view) => READINGS[view] ?? []), ...also]);
  const others = (reading: Reading) => Object.fromEntries(Object.entries(reading).filter(([key]) => !free.has(key as keyof Reading)));
  expect(others(now), `${why}: each view that does not read the part shows the values of the engine`).toEqual(others(before));
  if (main !== undefined) expect(now[main], `${why}: the view of the part shows no old value`).not.toEqual(before[main]);
}

/** A part that is bad in the first `Picture` reply. */
interface First {
  part: string;
  bad: string;
  readers: string[];
  /** Puts the bad part in `reply`. `now` is the picture of the engine, `look` the number of Cue stack 1. */
  spoil: (reply: Changed, now: Now, look: number) => void;
  /** Each `Changed` reply has the part whole (the part of each frame): the test spoils each of them too, until it repairs them. */
  perFrame: boolean;
}

/** The first row of each part of `parts`. */
const firstOf = <T extends { part: string }>(parts: T[]) => parts.filter((each, at) => parts.findIndex((other) => other.part === each.part) === at);

/** One bad value for each part of Execute, the outputs, the show, the rig and the programmer, and `null` for the patch and the layouts: `null` is no value of a part in a first `Picture`. */
const FIRST_PARTS: First[] = [
  ...PARTS.map(({ part, bad }): First => ({ part, bad: "a value of another kind", readers: ["Execute"], spoil: (reply, _now, look) => void (reply[part] = bad(look)), perFrame: false })),
  ...firstOf(OUTPUT_PARTS.filter(({ part }) => part !== "channels")).map(
    ({ part, bad, readers, spoil }): First => ({ part, bad, readers, spoil: "changed" in spoil ? spoil.changed : (reply) => void Object.assign(reply, spoil.picture), perFrame: "changed" in spoil }),
  ),
  ...firstOf(PROGRAMMER_PARTS.filter(({ via }) => via === undefined)).map(({ part, bad, value }): First => ({ part, bad, readers: GOOD[part].readers, spoil: (reply, now) => void (reply[part] = value(now)), perFrame: false })),
  { part: "patch", bad: "null", readers: GOOD.patch.readers, spoil: (reply) => void (reply.patch = null), perFrame: false },
  { part: "layouts", bad: "null", readers: GOOD.layouts.readers, spoil: (reply) => void (reply.layouts = null), perFrame: false },
];

/** The commands that make the engine send each part of the show again: the buttons, the pages, the options of the cue stacks, the cues and the layouts. */
const LOOKS_AGAIN: Command[] = [{ SetDefaultFadeOut: { seconds: 0 } }];
/** The commands that make the engine send the patch, the groups, the group masters and the palettes again. */
const PATCH_AGAIN: Command[] = [{ SetColourPalette: { name: "Warm", red: 65535, green: 32768, blue: 0 } }];

/** The kinds that Add output offers, and the line of the output 12, when a DDP device and a DMX USB Pro are plugged in and the output runs. */
const KINDS = (device: string) => ["DDP", `DDP ${device}`, "DMX USB Pro"];
const LINES = (device: string) => [`DDP to ${device}, running, 60 a second, universe 1\nDebug\nRemove output`];

/** The list of Patch for the garage rig: the name of each fixture, its type, its mode and its address. */
const GARAGE_PATCH = [
  "1: Mover, Varytec Hero Spot Wash 140 2in1 RGBW+W, 23 Channel, 1/1",
  "2: Haze, Stairville Hz-200 DMX, Default, 1/25",
  "3: UV wash, Cameo Thunderwash 600 UV, 4 Channel, 1/27",
  "4: Ball, Stairville Beam Ball 100 Quad LED, 49-Channel, 1/31",
  "5: Strobe, Eurolite LED IP PIX Strobe Frost, 7 Channel, 1/81",
  "6: LED Matrix line 1, Generic RGBW strip, 80 pixels, 2/1",
  "7: LED Matrix line 2, Generic RGBW strip, 80 pixels, 3/1",
  "8: LED Matrix line 3, Generic RGBW strip, 80 pixels, 4/1",
  "9: LED Matrix line 4, Generic RGBW strip, 80 pixels, 5/1",
];

/** The layout Show with each of its views and Masters. */
const SHOW_WITH_MASTERS: StoredLayout = {
  name: "Show",
  columns: 12,
  rows: 8,
  regions: [
    { view: "Execute", at: [1, 1, 9, 6] },
    { view: "Visualizer", at: [1, 7, 9, 2] },
    { view: "Masters", at: [10, 1, 3, 3] },
    { view: "Running", at: [10, 4, 3, 5] },
  ],
};

/**
 * For each part:
 * - `seed`: the commands that give the part a value that the view shows. Each other part has the value of a new show, or the value of the show of the test.
 * - `main` and `seen`: the value of `Reading` that the view of the part gives, and its value for the good first reply. `seen` gets the address of the DDP device.
 * - `also`: values of `Reading` that the bad part may change in a view that does not read it.
 * - `again`: the commands that make the engine send a good value of the part. A part of each frame needs none: the engine sends it in each reply.
 * - `fadeOut`: the Fade out of Cue stack 1 in seconds. The Mover goes to 0 only after it.
 */
const SHOWS: Record<string, { seed?: (look: number) => Command[]; main?: keyof Reading; seen?: (device: string) => unknown; also?: Array<keyof Reading>; again?: Command[]; fadeOut?: number }> = {
  buttons: { main: "buttons", seen: () => [{ name: "Cue stack 1", pressed: "true" }], again: LOOKS_AGAIN },
  pages: { seed: () => ["AddPage"], main: "pages", seen: () => ["Page 1", "Page 2"], again: LOOKS_AGAIN },
  // Lock keeps Arrange off, so the layout Show has Masters before Lock is on.
  locked: { seed: () => [{ StoreLayout: SHOW_WITH_MASTERS }, { LockExecute: { on: true } }], main: "lock", seen: () => ["true"], again: [{ LockExecute: { on: false } }] },
  priorities: { seed: (look) => [{ SetPriorityLevel: { stack: look, priority: "High" } }], main: "priority", seen: () => ["High"], again: LOOKS_AGAIN },
  fade_outs: { seed: (look) => [{ SetFadeOut: { stack: look, seconds: 2 } }], main: "fadeOut", seen: () => ["2"], again: LOOKS_AGAIN, fadeOut: 2 },
  solo_groups: { seed: (look) => [{ SetSoloGroup: { stack: look, group: "Front" } }], main: "soloGroup", seen: () => ["Front"], again: LOOKS_AGAIN },
  chase_orders: { seed: (look) => [{ SetChaseOrder: { stack: look, order: "PingPong" } }], main: "order", seen: () => ["Ping-pong"], again: LOOKS_AGAIN },
  timings: { seed: (look) => [{ SetTiming: { stack: look, timing: "Cue" } }], main: "timing", seen: () => ["Cue timing"], also: ["order"], again: LOOKS_AGAIN },
  default_fade_out: { seed: () => [{ SetDefaultFadeOut: { seconds: 1.5 } }], main: "defaultFadeOut", seen: () => ["1.5"], again: [{ SetDefaultFadeOut: { seconds: 1.5 } }] },
  show: { main: "save", seen: () => ["Autosave on"] },
  frame: { main: "frame", seen: () => ["1/1 128 · 1/6 230 · 1/8 18 · 1/14 230 · 1/16 255 · 1/21 5"] },
  universes: {},
  visualizer_window: {},
  adapters: { main: "kinds", seen: KINDS },
  ddp: { main: "kinds", seen: KINDS },
  state: { main: "running", seen: () => ["Cue stack 1"], also: ["grandMaster"] },
  project: { main: "lines", seen: LINES },
  "state.outputs": { main: "lines", seen: LINES },
  "project.outputs": { main: "lines", seen: LINES },
  patch: { main: "patch", seen: () => GARAGE_PATCH, again: PATCH_AGAIN },
  groups: { main: "groups", seen: () => ["Back", "Front"], again: PATCH_AGAIN },
  group_masters: { main: "masterFaders", seen: () => ["Group master of Front 100"], again: PATCH_AGAIN },
  palettes: { main: "colours", seen: () => ["Warm"], again: PATCH_AGAIN },
  position_palettes: { main: "positions", seen: () => ["Center"], again: PATCH_AGAIN },
  lights: { main: "held", seen: () => ["Mover"], again: [{ ReleaseProperty: { target: { Fixture: { fixture: 1 } }, property: "Position" } }] },
  held_channels: { seed: () => [{ SetChannel: { channel: { universe: 1, address: 30 }, value: 1 } }], main: "held", seen: () => ["Mover", "UV wash"], again: [{ SetChannel: { channel: { universe: 1, address: 29 }, value: 1 } }] },
  cues: { main: "buttons", seen: () => [{ name: "Cue stack 1", pressed: "true" }], again: LOOKS_AGAIN },
  layouts: { main: "layouts", seen: () => ["Show", "Programmer", "Patch", "Outputs", "Stage", "Song", "Engine", "8"], again: LOOKS_AGAIN },
  room: { again: [{ Place: { members: [{ Fixture: { fixture: 9 } }], act: { To: { axis: "X", mm: 1500 } } } }] },
};

for (const { part, bad, readers, spoil, perFrame } of FIRST_PARTS) {
  const { seed = () => [], main, seen, also = [], again = [], fadeOut = 0 } = SHOWS[part];
  test(`a bad ${part} (${bad}) in the first reply of the engine: the desk connects, the views that read it show a fault in ${readers.join(", ") || "no view"} only and no old value, the other views are live and set the DMX output, and a good ${part} removes the fault`, { tag: ["@FIRST-PICTURE-FAULT", ...channelsTag(part)] }, async ({ page, context, engine: ENGINE, adapters, network, clock }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => {
      errors.push(error.message);
      faults.emit("fault");
    });
    const device = await network.plug("Strip");
    const widget = await plugWidget(adapters, "EN000001");
    try {
      const look = await showOf(ENGINE, device.address, seed);
      await clock.advance(2 * (await framePeriod(ENGINE)));
      const address = `/?engine=ws://${ENGINE}/api`;

      // The first desk gets the good first reply. It shows the show, with a value in the part.
      await page.goto(address);
      await expect(statusOf(page)).toHaveText("connected");
      await useLayout(page, "Outputs");
      await expect(page.getByTestId("outputs")).toContainText(`DDP to ${device.address}, running`);
      for (const name of [`DDP ${device.address}`, "DMX USB Pro"]) await expect(outputsOf(page).getByRole("radio", { name, exact: true })).toHaveCount(1);
      await useLayout(page, "Show");
      await expectDimmers(ENGINE, 230, 0, "Cue stack 1 plays the Mover with the Grand Master at 90%");
      await expectFaultsIn(page, [], "the first desk shows no fault");
      const before = await reading(page);
      if (main !== undefined && seen !== undefined) expect(before[main], `the first desk shows the value of ${part}`).toEqual(seen(device.address));

      // The second desk gets the bad part in its first reply. It has no picture before. It connects, and the status stays connected.
      const second = await context.newPage();
      second.on("pageerror", (error) => {
        errors.push(error.message);
        faults.emit("fault");
      });
      const desk = await through(second, ENGINE);
      const now = await query(ENGINE);
      desk.first((reply) => spoil(reply, now, look));
      if (perFrame) desk.corrupt((reply) => spoil(reply, now, look));
      await second.goto(address);
      const plus = barOf(second).getByRole("button", { name: "+", exact: true });
      await untilPage(second, async () => (await statusOf(second).textContent()) === "unreadable reply" || (await plus.getAttribute("aria-disabled")) !== "true");
      /** The desk has no error, its one connection, and the status connected. The reads do not wait. */
      const expectKept = async (why: string) => expect({ errors, opened: desk.opened(), closed: desk.closed(), status: await statusOf(second).textContent() }, why).toEqual({ errors: [], opened: 1, closed: 0, status: "connected" });
      const gone = () => errors.length > 0 || desk.closed() > 0;
      await expectKept(`a bad ${part} in the first reply: the desk connects`);
      await expectStatusColour(statusOf(second), "neutral", `a bad ${part} in the first reply`);

      // The views that read the part show one fault and no old value. Each other view shows what the first desk shows.
      await expectFaultsIn(second, readers, `a bad ${part} in the first reply shows a fault in ${readers.join(", ") || "no view"} only`);
      expectOtherViews(await reading(second), before, readers, main, also, `a bad ${part} in the first reply`);

      // The other views are live. A press on the button of Cue stack 1 stops it and starts it again.
      if (!readers.includes("Execute")) {
        const stack = buttonOf(second, "Cue stack 1");
        expect(await pressable(stack), `the button of Cue stack 1 works after a bad ${part}`).toBe(true);
        await stack.click();
        await expect(stack).toHaveAttribute("aria-pressed", "false");
        await clock.advance(fadeOut * 1000);
        await expectDimmers(ENGINE, 0, 0, `the button of Cue stack 1 stops it after a bad ${part}`);
        await stack.click();
        await expect(stack).toHaveAttribute("aria-pressed", "true");
        await expectDimmers(ENGINE, 230, 0, `the button of Cue stack 1 starts it after a bad ${part}`);
      }
      if (part === "state") {
        // The Grand Master and Execute read the state: the Programmer sets the DMX output. The Intensity of the Mover goes to full and to 0, and Release gives the Mover back to Cue stack 1.
        await useLayout(second, "Programmer");
        const mover = fixturesOf(second).getByRole("button", { name: "Mover", exact: true });
        expect(await pressable(mover), `the Mover works in the Programmer after a bad ${part}`).toBe(true);
        await toggle(mover, true);
        await showFader(second, "Intensity");
        const intensity = programmerOf(second).getByRole("slider", { name: "Intensity", exact: true });
        await intensity.focus();
        for (const [key, value, level] of [["End", "100", 230], ["Home", "0", 0]] as const) {
          await intensity.press(key);
          await expect(intensity).toHaveAttribute("aria-valuenow", value);
          await expectDimmers(ENGINE, level, 0, `the Intensity of the Mover at ${value}% in the Programmer sets the DMX output after a bad ${part}`);
        }
        const release = (await barControls(second)).getByRole("button", { name: "Release", exact: true });
        expect(await pressable(release), `Release in the bar works after a bad ${part}`).toBe(true);
        await release.click();
        await expectDimmers(ENGINE, 230, 0, `Release in the bar gives the Mover back to Cue stack 1 after a bad ${part}`);
        await useLayout(second, "Show");
      } else {
        // The Grand Master shows the level of the engine, and a press on it moves it to 80%.
        const master = await GRAND_MASTER(second);
        expect(await master.getAttribute("aria-disabled"), `the Grand Master works after a bad ${part}`).not.toBe("true");
        expect(await master.getAttribute("aria-valuenow"), `the Grand Master shows the level of the engine after a bad ${part}`).toBe("90");
        await master.focus();
        await master.press("PageDown");
        await untilPage(second, async () => gone() || (await statusOf(second).textContent()) !== "connected" || (await master.getAttribute("aria-valuenow")) === "80", [faults, "fault"]);
        await expectDimmers(ENGINE, 204, 0, `the Grand Master at 80% sets the DMX output after a bad ${part}`);
      }
      await expectKept(`a bad ${part}: the presses make no error and no new connection`);
      await expectFaultsIn(second, readers, `the next replies have no new ${part}: the fault stays`);

      // The engine sends a good value of the part. The next reply, with the Grand Master at 70%, finds the fault gone: the second desk shows what the first desk shows.
      desk.repair();
      for (const command of again) await accepts(ENGINE, command);
      await accepts(ENGINE, { SetMaster: { level: 179 } });
      for (const desker of [page, second]) {
        const master = await GRAND_MASTER(desker);
        await untilPage(second, async () => gone() || (await statusOf(second).textContent()) !== "connected" || (await master.getAttribute("aria-valuenow")) === "70", [faults, "fault"]);
      }
      await expectKept(`a good ${part} makes no error and no new connection`);
      await expectFaultsIn(second, [], `a good ${part} removes the fault`);
      expect(await reading(second), `the second desk shows what the first desk shows after a good ${part}`).toEqual(await reading(page));
      await expectDimmers(ENGINE, 179, 0, `the Grand Master at 70% sets the DMX output after a good ${part}`);

      // Execute works with the good values: a press on the button of Cue stack 1 stops it.
      const stack = buttonOf(second, "Cue stack 1");
      expect(await pressable(stack), `the button of Cue stack 1 works after a good ${part}`).toBe(true);
      await stack.click();
      await expect(stack).toHaveAttribute("aria-pressed", "false");
      await clock.advance(fadeOut * 1000);
      await expectDimmers(ENGINE, 0, 0, `the button of Cue stack 1 stops it after a good ${part}`);
    } finally {
      await widget.unplug();
    }
  });
}

// A message of the engine that is not a reply still makes the desk show "unreadable reply" (A 110): the status is red, the desk closes the connection, and no control works. No view shows a fault.
for (const text of ["not json", '{"Picture": null}']) {
  test(`a message that is not a reply (${text}) shows unreadable reply: the desk closes the connection, shows no fault, and its controls do not work`, { tag: ["@FIRST-PICTURE-FAULT"] }, async ({ page, engine: ENGINE }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => {
      errors.push(error.message);
      faults.emit("fault");
    });
    let closed = 0;
    await page.routeWebSocket(`ws://${ENGINE}/api`, (desk) => {
      desk.onClose(() => {
        closed += 1;
        faults.emit("fault");
      });
      desk.onMessage(() => desk.send(text));
    });
    await page.goto(`/?engine=ws://${ENGINE}/api`);
    await untilPage(page, async () => (await statusOf(page).textContent()) === "unreadable reply");
    await afterEmitted(faults, "fault", () => closed).toBeGreaterThan(0);
    await expectStatusColour(statusOf(page), "red", `the message ${text}`);
    expect({ errors, faults: await page.getByRole("alert").count() }, `the message ${text} makes no error and no fault`).toEqual({ errors: [], faults: 0 });
    const master = await GRAND_MASTER(page);
    expect(await master.getAttribute("aria-disabled"), `the Grand Master does not work after the message ${text}`).toBe("true");
    expect(await barOf(page).getByRole("button", { name: "+", exact: true }).getAttribute("aria-disabled"), `the bar does not work after the message ${text}`).toBe("true");
  });
}

/** The output 12 of the engine sends universe 1 to a DDP device at `address`. */
const outputTo = (address: string, output = OUTPUT): Command => ({ SetOutput: { output, kind: { Ddp: { address, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: null } });

/** The next new line in the list `list` throws an error in the page, as a fault in the code of the view. A view that shows again has a new list, with no fault. */
const failsAtNextLine = (list: Locator) =>
  list.evaluate((lines) => {
    lines.insertBefore = () => {
      throw new Error("the list fails");
    };
  });

// PAGE-RETURN: a fault in one view stays in that view. The list of Running fails when Cue stack 1 starts, and the list of Outputs fails when the engine gets a second output, with Debug open.
// The region of the view shows the fault and one button, and no other view and no other place shows a fault. The page does not load again. Execute sets the DMX output, and the status shows each engine frame.
// A press on "Show view again" shows the view with the values of now, and its controls work.
test("a fault in Running or in Outputs shows in that view only: a press in Execute sets the DMX output, the page does not load again, and Show view again shows the view with its values of now. A fault in Execute ends its tool, and Page 1 shows when Page 2 fails again", { tag: ["@STAY-LIVE", "@PAGE-RETURN", "@DESK-STATUS", "@STAY-LIVE-REPAIR"] }, async ({ page, engine: ENGINE, network }) => {
  const device = await network.plug("Strip");
  const second = await network.plug("Second");
  await page.goto(`/?engine=ws://${ENGINE}/api`);
  await expect(statusOf(page)).toHaveText("connected");
  let loads = 0;
  page.on("load", () => (loads += 1));
  await accepts(ENGINE, outputTo(device.address));
  const stack = buttonOf(page, "Cue stack 1");

  const views: Array<{ view: string; list: () => Locator; act: () => Promise<void>; again: () => Promise<void> }> = [
    {
      view: "Running",
      list: () => runningOf(page).getByRole("list"),
      act: async () => {
        await record(page, "Mover");
        await expect(stack).toHaveAttribute("aria-pressed", "true");
      },
      again: async () => {
        await expect(runningOf(page).getByRole("listitem")).toHaveCount(1);
        await runningOf(page).getByRole("listitem").filter({ hasText: "Cue stack 1" }).getByRole("button", { name: "Stop", exact: true }).click();
        await expect(runningOf(page).getByRole("listitem")).toHaveCount(0);
      },
    },
    {
      view: "Outputs",
      list: () => page.getByTestId("outputs"),
      act: async () => {
        await stack.click();
        await useLayout(page, "Outputs");
        await page.getByTestId("outputs").getByRole("button", { name: "Debug" }).click();
        await expect(page.getByTestId(`debug-${OUTPUT}`)).toHaveCount(1);
        await accepts(ENGINE, outputTo(second.address, OUTPUT + 1));
      },
      again: async () => {
        await expect(page.getByTestId("outputs").getByRole("listitem")).toContainText([`DDP to ${device.address}`, `DDP to ${second.address}`]);
        await useLayout(page, "Show");
        await stack.click();
      },
    },
  ];
  for (const { view, list, act, again } of views) {
    await expectFaultsIn(page, [], `no fault before the fault in ${view}`);
    await failsAtNextLine(list());
    await act();
    await expectFaultsIn(page, [view], `the fault in ${view} shows in ${view} only`);
    await expectOutput(ENGINE, { mover: 255, uv: 0 }, `Cue stack 1 plays with the fault in ${view}`);
    await stack.click();
    await expectOutput(ENGINE, { mover: 0, uv: 0 }, `the button of Cue stack 1 stops it with the fault in ${view}`);
    await stack.click();
    await expectOutput(ENGINE, { mover: 255, uv: 0 }, `the button of Cue stack 1 starts it with the fault in ${view}`);
    await expect(statusOf(page), `the status shows each engine frame with the fault in ${view}`).toHaveAttribute("data-frame", String((await query(ENGINE)).state.frame));

    if (view === "Outputs") await useLayout(page, "Outputs");
    const region = page.getByRole("region", { name: view, exact: true });
    await expect(region.getByRole("alert")).toHaveText("This view stopped. The other views and the output work.");
    await region.getByRole("button", { name: "Show view again", exact: true }).click();
    await again();
    await expectFaultsIn(page, [], `no fault after Show view again in ${view}`);
    await expectOutput(ENGINE, { mover: 0, uv: 0 }, `${view} works after Show view again`);
  }

  // STAY-LIVE-REPAIR: Execute fails when the engine gets a third page, while Page 2 shows and Cue stack options is on. The tool ends with the view: the region at the right edge goes, and the desk has no edge.
  const execute = executeOf(page);
  const options = execute.getByRole("button", { name: "Cue stack options", exact: true });
  const viewAgain = execute.getByRole("button", { name: "Show view again", exact: true });
  const expectExecute = async (name: string) => {
    await expectFaultsIn(page, [], `no fault in ${name} after Show view again`);
    await expectPlace(page, "Show", name);
    await expect(options).toHaveAttribute("aria-pressed", "false");
    await showTab(page, "Page 1");
    await toggle(stack, true);
    await expectOutput(ENGINE, { mover: 255, uv: 0 }, `the button of Cue stack 1 starts it after ${name} came back`);
    await toggle(stack, false);
    await expectOutput(ENGINE, { mover: 0, uv: 0 }, `the button of Cue stack 1 stops it after ${name} came back`);
  };
  await execute.getByRole("button", { name: "Add page", exact: true }).click();
  await expectPlace(page, "Show", "Page 2");
  await toggle(options, true);
  await expect(page.getByTestId("options-edge")).toBeVisible();
  await failsAtNextLine(execute.getByRole("tablist", { name: "Page", exact: true }));
  await accepts(ENGINE, "AddPage");
  await expect(execute.getByRole("alert")).toHaveText("This view stopped. The other views and the output work.");
  await expect(page.getByTestId("options-edge")).toBeHidden();
  await expectDeskEdge(page, "none", "while Execute shows its fault");
  await expectFaultsIn(page, ["Execute"], "the fault in Execute shows in Execute only");
  await viewAgain.click();
  await expectExecute("Page 2");

  // The fault stays while Page 2 is selected: one press on Show view again shows Page 1.
  await page.evaluate(() => {
    const set = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function (this: Element, name: string, value: string) {
      if (name === "aria-selected" && String(value) === "true" && this.textContent === "Page 2") throw new Error("Page 2 fails");
      set.call(this, name, value);
    };
  });
  await execute.getByRole("tab", { name: "Page 2", exact: true }).click();
  await expectFaultsIn(page, ["Execute"], "the fault of Page 2 shows in Execute only");
  await viewAgain.click();
  await expectExecute("Page 1");
  expect(loads, "the page did not load again").toBe(0);
});

/** The page shows a picture of the engine. */
const expectPicture = (page: Page) => expect(statusOf(page)).toHaveAttribute("data-frame", /^\d+$/);

// STAY-LIVE-REPAIR: the operator presses Programmer before the page has its first picture. Programmer stays when the picture comes: with no layout from before, and after a fault, when the desk remembers Stage.
// Open gives the show a higher number, and the desk is made again for that number.
for (const { show, opens } of [{ show: "the first show of the engine", opens: false }, { show: "a show after Open", opens: true }]) {
  test(`a layout that the operator presses before the first picture stays when the picture comes, with ${show}`, { tag: ["@DESK-STATUS", "@STAY-LIVE-REPAIR"] }, async ({ page, engine: ENGINE, network }, testInfo) => {
    const device = await network.plug("Strip");
    if (opens) {
      const second = testInfo.outputPath("second.bossylights");
      copyFileSync(GARAGE, second);
      expect(await request(ENGINE, { OpenShow: { path: second } })).toBe("Accepted");
    }
    expect((await query(ENGINE)).show_id > 0).toBe(opens);
    await accepts(ENGINE, outputTo(device.address));
    const desk = await through(page, ENGINE);
    const programmer = barOf(page).getByRole("button", { name: "Programmer", exact: true });
    const loads: Array<{ why: string; load: () => Promise<unknown> }> = [
      { why: "with no layout from before", load: () => page.goto(`/?engine=ws://${ENGINE}/api`) },
      { why: "after a fault in Stage", load: () => loadedAgain(page, () => failsAtNextPicture(page, ENGINE)) },
    ];
    for (const { why, load } of loads) {
      const letGo = desk.hold();
      await load();
      await programmer.click();
      await expect(programmer, why).toHaveAttribute("aria-pressed", "true");
      await expect(statusOf(page), why).not.toHaveAttribute("data-frame", /./);
      letGo();
      await expectPicture(page);
      await settled(page);
      await expect(barOf(page).getByRole("group", { name: "Layouts", exact: true }).locator('[aria-pressed="true"]'), why).toHaveText("Programmer");
      expect(await page.getByRole("alert").count(), why).toBe(0);
      await showLayout(page, "Stage");
    }
    await record(page, "Mover");
    await expectOutput(ENGINE, { mover: 255, uv: 0 }, "the desk works after the presses");
  });
}

// PAGE-RETURN: the status line, which is in no view, fails at each load of the page. The desk loads itself again, and after some loads it stops: the page has only the text and one button, and it does not load in a loop.
// The DMX output goes on. A press on the button loads the page one time: with the fault still there, the text comes back. With the fault gone, the desk works.
// STAY-LIVE-REPAIR: a press before the first picture, and the repeat of a held key, do not set the count of the faults back. A press on the desk that shows does.
test("the page fails again after each load: the desk loads itself no more, and shows one button that loads it one time. The DMX output goes on, and the desk works when the fault is gone. Only a press on the desk that shows sets the count of the faults back", { tag: ["@STAY-LIVE", "@PAGE-RETURN", "@DESK-STATUS", "@STAY-LIVE-REPAIR"] }, async ({ page, engine: ENGINE, network }) => {
  const device = await network.plug("Strip");
  await accepts(ENGINE, outputTo(device.address));
  let loads = 0;
  // A page that fails before all its files came has no event "load".
  page.on("framenavigated", () => (loads += 1));
  const fault = await page.addInitScript(() => {
    const set = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function (this: Element, name: string, value: string) {
      if (name === "data-frame") throw new Error("the status line fails");
      set.call(this, name, value);
    };
    // The page started and has no picture yet.
    document.addEventListener("DOMContentLoaded", () => {
      document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "x", repeat: true, bubbles: true }));
    });
  });
  const again = page.getByRole("button", { name: "Show the desk again", exact: true });
  const expectStopped = async () => {
    await expect(page.getByRole("alert")).toHaveText("The desk stopped again after each start. This does not stop the output.");
    await expect(page.getByRole("button")).toHaveCount(1);
    await expect(again).toHaveCount(1);
  };
  await page.goto(`/?engine=ws://${ENGINE}/api`);
  await expectStopped();
  const stopped = loads;
  expect(stopped, "the desk loads itself again before it stops").toBeGreaterThan(1);

  const uv = (intensity: number): Command => ({ SetIntensity: { target: { Fixture: { fixture: 3 } }, intensity } });
  await accepts(ENGINE, uv(65535));
  await expectOutput(ENGINE, { mover: 0, uv: 255 }, "the DMX output goes on while the desk does not show");
  await loadedAgain(page, () => again.click());
  await expectStopped();
  await accepts(ENGINE, uv(0));
  await expectOutput(ENGINE, { mover: 0, uv: 0 }, "the DMX output goes on after the press");
  expect(loads, "a press on the button loads the page one time").toBe(stopped + 1);

  await fault.dispose();
  await loadedAgain(page, () => again.click());
  await expect(statusOf(page)).toHaveText("connected");
  await record(page, "Mover");
  await expectOutput(ENGINE, { mover: 255, uv: 0 }, "the desk works when the fault is gone");
  expect(loads, "the desk without the fault loads one time").toBe(stopped + 2);

  // A load by the operator is no fault: the desk shows after each one, also with no press between them.
  for (let load = 1; load <= stopped + 1; load += 1) {
    await page.reload();
    await expect(statusOf(page), `load ${load} by the operator`).toHaveText("connected");
    expect(await page.getByRole("alert").count()).toBe(0);
  }

  // A press on the desk that shows sets the count of the faults back: the desk comes back after each fault, and the DMX output stays.
  for (let failure = 1; failure <= stopped + 1; failure += 1) {
    await loadedAgain(page, () => failsAtNextPicture(page, ENGINE));
    await expectPicture(page);
    await showLayout(page, LAYOUTS[failure % LAYOUTS.length]);
    await expectOutput(ENGINE, { mover: 255, uv: 0 }, `the DMX output stays after the fault ${failure}`);
  }
  // A key that the operator holds from before the first fault repeats on each page. It is no press on the desk: the desk stops.
  await page.keyboard.down("x");
  for (let failure = 1; failure < stopped; failure += 1) {
    await loadedAgain(page, () => failsAtNextPicture(page, ENGINE));
    await expectPicture(page);
    await page.keyboard.down("x");
  }
  await failsAtNextPicture(page, ENGINE);
  await expectStopped();
  await expectOutput(ENGINE, { mover: 255, uv: 0 }, "the DMX output stays while the desk does not show");
});
