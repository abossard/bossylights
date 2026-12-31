import type { Page } from "@playwright/test";
import { createSocket } from "node:dgram";
import { mkdirSync, writeFileSync } from "node:fs";
import { request, send } from "../api";
import { actionOf, openDesk, widgetOf } from "../desk";
import { plugAgain, test, USB_GONE } from "../devices";
import { expect, test as real } from "../engine";
import { settled } from "../settled";

// The layout Engine and Doctor in the new window. The operator unplugs the DMX USB Pro of the garage rig: the Engine map, Doctor and the dock show the same error in the same colour, and 1 press goes to the output.
// Cue stacks and values do not matter here: the Mover is at full so that its output has light to lose.
const MOVER = 1;
const SPAN_MS = 2000;
const DANGER = "rgb(255, 74, 61)";

const partOf = (page: Page, name: string) => widgetOf(page, "Engine map").getByRole("button", { name: new RegExp(`^${name}: `) });
const rigOf = (page: Page) => widgetOf(page, "State of the rig").getByRole("button");
const doctorOf = (page: Page) => page.getByRole("region", { name: "Doctor", exact: true });

test("Engine: the operator sees the time of a press and the load, and an output that is gone has 1 colour in the Engine map, in Doctor and in the dock, until it is back", { tag: ["@ENGINE-VIEW"] }, async ({ page, engine: ENGINE, clock, adapters, devices }) => {
  await openDesk(page, ENGINE, "Show");
  await page.keyboard.press("Meta+8");
  const map = widgetOf(page, "Engine map");
  await expect(map).toHaveCount(1);
  expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture: MOVER } }, intensity: 65535 } })).toHaveProperty("Grabbed");
  await clock.advance(SPAN_MS);
  await settled(page);
  await expect(partOf(page, "Devices")).toHaveAttribute("data-lamp", "ok");

  // A press of the operator: its way has the time of each step.
  await widgetOf(page, "Blackout").getByRole("button").click();
  await expect(rigOf(page)).toContainText("Blackout is on");
  await rigOf(page).click();
  await doctorOf(page).getByRole("button", { name: "End Blackout", exact: true }).click();
  await clock.advance(SPAN_MS);
  await expect(map.getByRole("group", { name: "Last press" }).getByRole("listitem")).toHaveText([/^Read.*s$/, /^Wait for the next frame.*s$/, /^Engine frame.*s$/, /^Wait for the output.*s$/, /^DMX cable.*s$/]);
  await expect(widgetOf(page, "Session log").getByRole("row").nth(1)).toContainText("Blackout off (window)");

  // Each summary of the load that the engine has for the outputs shows in the details.
  const details = widgetOf(page, "Engine details");
  await partOf(page, "Devices").click();
  const { Load } = (await request(ENGINE, "Load")) as unknown as { Load: { outputs: { lateness: unknown; press: unknown }[] } };
  const times = Load.outputs.flatMap(({ lateness, press }) => [lateness, press]).filter((each) => each !== null);
  await expect(details.getByRole("table", { name: "Load", exact: true }).getByRole("row")).toHaveCount(times.length + 1);

  await devices.usb.unplug();
  await clock.advance(SPAN_MS, USB_GONE);
  await expect(partOf(page, "Devices")).toHaveAttribute("data-lamp", "danger");
  await expect(partOf(page, "Devices")).toHaveCSS("background-color", DANGER);
  await expect(rigOf(page)).toContainText("DMX USB Pro");
  await expect(rigOf(page).locator(".k-lamp")).toHaveCSS("background-color", DANGER);
  await page.keyboard.press("Meta+b");
  await expect(rigOf(page), "Blackout is a second error, and the worst one stays first").toContainText(/Rig: 1 of \d.*DMX USB Pro/s);
  for (const [part, target] of [["Output loop", "Output loop"], ["Devices", "DMX USB Pro"]] as const) {
    await partOf(page, part).click();
    await expect(actionOf(page, `Show ${target}`), "the action names the error of the selected part").toBeVisible();
  }
  await page.keyboard.press("Meta+b");
  await rigOf(page).click();
  const error = doctorOf(page).getByRole("listitem").filter({ hasText: "DMX USB Pro" });
  await expect(error).toHaveAttribute("data-lamp", "danger");
  await expect(error).toContainText("Mover");
  await error.getByRole("button", { name: "Show DMX USB Pro", exact: true }).click();
  await expect(doctorOf(page)).toHaveCount(0);
  await expect(widgetOf(page, "Connections").getByRole("option", { name: "DMX USB Pro", exact: true })).toHaveAttribute("aria-selected", "true");

  await clock.now(USB_GONE); // the frames of the presses since the last advance found no adapter
  await plugAgain({ adapters });
  await clock.advance(SPAN_MS);
  await page.keyboard.press("Meta+8");
  await expect(partOf(page, "Devices")).toHaveAttribute("data-lamp", "ok");
  await expect(widgetOf(page, "Session log")).toContainText("Ended: DMX USB Pro, not connected");
  await expect(actionOf(page, "Show the error")).toHaveAttribute("aria-disabled", "true");
});

/** A device of the test that counts for itself: the time of each whole frame, which has the flag Push. */
async function openCounter() {
  const socket = createSocket({ type: "udp4", recvBufferSize: 4 << 20 });
  const times: number[] = [];
  socket.on("message", (packet) => { if (packet[0]! & 1) times.push(performance.now()); });
  await new Promise<void>((bound) => socket.bind(0, "127.0.0.1", bound));
  return { address: `127.0.0.1:${socket.address().port}`, inLastSecond: () => { const now = performance.now(); return times.filter((time) => now - time <= 1000).length; }, close: () => socket.close() };
}
/** A script that does much work for each picture, so it misses frames and still draws. */
const SLOW = `(function () {
  var algo = { apiVersion: 3, name: "Too much work", usesAudio: false, acceptColors: 1, properties: [] };
  algo.rgbMapStepCount = function () { return 1; };
  algo.rgbMapSetColors = function () {};
  algo.rgbMap = function (width, height) {
    var cells = new Float32Array(width * height * 3);
    for (var at = 0; at < 400000; at++) cells[at % cells.length] = Math.abs(Math.sin(at));
    return cells;
  };
  return algo;
})();`;
/** LED Matrix line 1 of the garage rig, in universe 2. */
const LINE = 6;
const COUNTED = 1;
const NOTHING_THERE = 2;

real.describe("with the clock of the computer", () => {
  real.use({ clockMode: "real", ownFxScripts: async ({}, use, testInfo) => { const folder = testInfo.outputPath("scripts"); mkdirSync(folder, { recursive: true }); writeFileSync(`${folder}/much.js`, SLOW); await use(folder); } });

  real("Engine: the frames of each output are those that its device counts, and a script that is too slow has its name in the Engine map and in Doctor", { tag: ["@ENGINE-VIEW"] }, async ({ page, engine: ENGINE }) => {
    const counter = await openCounter();
    const output = (number: number, address: string, universe: number) => send(ENGINE, { SetOutput: { output: number, kind: { Ddp: { address, color: "Rgbw" } }, universes: [universe], rate: "30" } });
    expect(await output(COUNTED, counter.address, 2)).toBe("Accepted");
    expect(await send(ENGINE, { SetOutput: { output: NOTHING_THERE, kind: { DmxUsbPro: { adapter: 1 } }, universes: [1], rate: "44" } })).toBe("Accepted");
    expect(await send(ENGINE, { SetGroup: { name: "Line", members: [{ Fixture: { fixture: LINE } }] } })).toBe("Accepted");

    // A cue stack with the script plays, and a second window shows its preview.
    await openDesk(page, ENGINE, "FX");
    const library = widgetOf(page, "FX library");
    await library.getByRole("searchbox", { name: "Search" }).fill("too much");
    await library.getByRole("button", { name: "Too much work", exact: true }).click();
    await actionOf(page, "Play live").click();
    await expect(actionOf(page, "Stop")).toHaveAttribute("aria-pressed", "true");
    const map = await page.context().newPage();
    await openDesk(map, ENGINE, "Engine");

    await partOf(map, "Devices").click();
    const row = (name: string) => widgetOf(map, "Engine details").getByRole("table", { name: "Outputs" }).getByRole("row").filter({ hasText: name });
    /** The count of the page less the count of the device, for the same second. The engine counts in steps of 0.1 s, and the page asks each 0.5 s. */
    const difference = async () => Math.abs(Number(/(\d+) frame/.exec(await row("LED controller").innerText())?.[1] ?? NaN) - counter.inLastSecond());
    await expect.poll(counter.inLastSecond).toBeGreaterThan(20);
    await expect.poll(difference).toBeLessThanOrEqual(3);
    await expect(row("DMX USB Pro"), "an output with no device sends nothing, whatever its rate is").toContainText("0 frames");
    await expect(partOf(map, "DMX calculation")).toHaveAttribute("aria-label", "DMX calculation: Too much work is too slow");
    await rigOf(map).click();
    await expect(doctorOf(map).getByRole("listitem").filter({ hasText: "Too much work is too slow" })).toContainText("missed");
    counter.close();
  });
});
