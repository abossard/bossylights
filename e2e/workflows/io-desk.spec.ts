import type { Page } from "@playwright/test";
import { query, send } from "../api";
import { lowerKey } from "../controller";
import { litOf } from "../delta";
import { actionOf, drag, lineOf, middleOf, openDesk, widgetOf } from "../desk";
import { expect, test } from "../engine";
import { afterEmitted, afterEngine, afterFrames } from "../settled";
import { plugWidget } from "../widget";

/** In this time each output sends a frame of the last change. */
const NEXT_FRAMES_MS = 40;
/** By hand from the garage show: the Mover is at 1/1. Its dimmers are 1/6 and 1/14, and its Color macro at 1/21 rests at 5. */
const MOVER = 1;
const FULL = { "1/6": 255, "1/14": 255, "1/21": 5 };
const DARK = { "1/21": 5 };

const outputs = (page: Page) => widgetOf(page, "Connections").getByRole("listbox", { name: "Outputs", exact: true });
const universe = (page: Page, number: number) => widgetOf(page, "Connections").getByRole("option", { name: `Universe ${number}`, exact: true });
const endOf = (page: Page, number: number) => widgetOf(page, "Connections").getByRole("button", { name: `Connect universe ${number}`, exact: true });
/** The setup of each output of the engine. A change of an output ends with its next frame. */
const setUpsOf = async (engine: string) => (await query(engine)).project.outputs.flatMap((output) => (output && "Kind" in output ? [output.Kind] : []));

test("I/O: the operator adds a device of the network, drags a universe to it, connects a DMX USB Pro with Connect, disconnects both and takes it back, and the devices show the DMX values", async ({ page, engine: ENGINE, adapters, network, clock, frames }) => {
  const [strip, other] = [await network.plug("Strip"), await network.plug("Bar")];
  const usb = await plugWidget(adapters, "EN000001");
  expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture: MOVER } }, intensity: 65535 } })).toHaveProperty("Grabbed");
  const expectStrip = async (lit: Record<string, number>, why: string) => { await clock.advance(NEXT_FRAMES_MS); await afterFrames(frames.log, () => litOf(1, strip.last()?.channels ?? []), why).toEqual(lit); };
  const setUps = async (engine: string) => { await clock.advance(NEXT_FRAMES_MS); return setUpsOf(engine); };
  await openDesk(page, ENGINE, "I/O");
  // The controller and the Library start as strips at the sides.
  await expect(widgetOf(page, "Controller")).toHaveCount(0);
  const found = widgetOf(page, "Connections").getByRole("region", { name: "Found on the network", exact: true });
  await expect(found.getByRole("button", { name: `Add ${other.address}`, exact: true })).toHaveCount(1);

  await found.getByRole("button", { name: `Add ${strip.address}`, exact: true }).click();
  await expect(found.getByRole("button", { name: `Add ${strip.address}`, exact: true }), "a device in use is not in the list").toHaveCount(0);
  const led = outputs(page).getByRole("option", { name: "LED controller", exact: true });
  await expect(led).toHaveAttribute("aria-selected", "true");
  await expect(led).toContainText("No universe");
  await drag(page, await middleOf(endOf(page, 1)), await middleOf(led));
  await afterEngine(() => setUps(ENGINE)).toEqual([{ kind: { Ddp: { address: strip.address, color: "Rgbw" } }, universes: [1] }]);
  await expectStrip(FULL, "after the drag");
  await expect(widgetOf(page, "I/O details")).toContainText("Connected");

  // Universe 2 with Command 1 more: the output then has both.
  await universe(page, 2).click();
  await actionOf(page, "Connect").click();
  await expect(lineOf(page)).toContainText("Press an output");
  await led.click();
  await afterEngine(async () => (await setUps(ENGINE))[0]?.universes).toEqual([1, 2]);

  // The adapter shows with no universe while it is plugged in. Enter starts the line, an arrow goes to an output, and Enter ends it.
  const pro = outputs(page).getByRole("option", { name: /^DMX USB Pro/ });
  await expect(pro).toContainText("No universe");
  await universe(page, 1).click();
  await page.keyboard.press("Enter");
  await expect(led).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(pro).toBeFocused();
  await page.keyboard.press("Enter");
  await afterEngine(async () => (await setUps(ENGINE)).at(-1)?.universes).toEqual([1]);
  await clock.advance(NEXT_FRAMES_MS);
  await afterEmitted(usb.messages, "message", () => usb.last(6)?.[6], "the adapter gets 1/6").toBe(255);

  await pro.getByRole("button", { name: "Disconnect universe 1", exact: true }).click();
  await afterEngine(async () => (await setUps(ENGINE)).length).toBe(1);
  await expect(pro, "the adapter stays in the list").toContainText("No universe");
  await led.click();
  await actionOf(page, "Disconnect").click();
  await afterEngine(async () => (await setUps(ENGINE))[0]?.universes).toEqual([]);
  await page.keyboard.press("Meta+z");
  await afterEngine(async () => (await setUps(ENGINE))[0]?.universes, "Undo").toEqual([1, 2]);
  await expectStrip(FULL, "after Undo");

  // The operator types the address of the other device, gives it universe 1 with the choice of the output, and removes it.
  await page.keyboard.press("n");
  const details = widgetOf(page, "I/O details");
  await expect(details.getByLabel("IP address", { exact: true })).toBeFocused();
  await page.keyboard.type("192.168.1");
  await page.keyboard.press("Enter");
  await expect(details).toContainText("Type an IP address");
  await details.getByLabel("IP address", { exact: true }).fill(other.address);
  await page.keyboard.press("Enter");
  await expect(outputs(page).getByRole("option", { name: "LED controller", exact: true })).toHaveCount(2);
  await universe(page, 1).click();
  await details.getByRole("combobox", { name: /^Output / }).click();
  await page.getByRole("option", { name: `LED controller, ${other.address}`, exact: true }).click();
  // The new output gets the universe before the other one loses it.
  await afterEngine(async () => (await setUps(ENGINE))[1]?.universes, "the other device has universe 1").toEqual([1]);
  await afterEngine(async () => (await setUps(ENGINE))[0]?.universes, "the first device has it no more").toEqual([2]);
  await clock.advance(NEXT_FRAMES_MS);
  await afterFrames(frames.log, () => litOf(1, other.last()?.channels ?? []), "the other device").toEqual(FULL);
  await outputs(page).getByRole("option", { name: "LED controller", exact: true }).last().click();
  await actionOf(page, "Remove output").click();
  await afterEngine(async () => (await setUps(ENGINE)).map(({ universes }) => universes)).toEqual([[2]]);
});

test("I/O: the desk shows what the MIDI controller sends, and the operator gives Blackout to a button", async ({ page, engine: ENGINE, network, midi, clock, frames }) => {
  const strip = await network.plug("Strip");
  expect(await send(ENGINE, { AddOutput: { kind: { Ddp: { address: strip.address, color: "Rgbw" } }, universes: [1] } })).toBe("Accepted");
  expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture: MOVER } }, intensity: 65535 } })).toHaveProperty("Grabbed");
  const expectStrip = async (lit: Record<string, number>, why: string) => { await clock.advance(NEXT_FRAMES_MS); await afterFrames(frames.log, () => litOf(1, strip.last()?.channels ?? []), why).toEqual(lit); };
  const heard = page.waitForEvent("websocket", (socket) => socket.url().endsWith("/controller"));
  await openDesk(page, ENGINE, "I/O");
  await heard;
  const controller = await midi.plug();
  const input = widgetOf(page, "Inputs").getByRole("option", { name: "APC mini mk2", exact: true });
  await input.click();
  await expectStrip(FULL, "before the press");

  controller.press(lowerKey(3));
  controller.release(lowerKey(3));
  await expect(input).toContainText("Below 3, value 127, 0");
  const details = widgetOf(page, "I/O details");
  await expect(details.getByRole("table", { name: "Messages", exact: true })).toContainText("Note 102");
  await details.getByRole("combobox", { name: /^Function / }).click();
  await page.getByRole("option", { name: "Blackout", exact: true }).click();
  await afterEngine(async () => (await query(ENGINE)).mappings.map(({ control, action }) => ({ control, action }))).toEqual([{ control: "Below 3", action: "Blackout" }]);
  await expect(details.getByRole("table", { name: "Your mappings", exact: true })).toContainText("Blackout");

  controller.press(lowerKey(3));
  controller.release(lowerKey(3));
  await afterEngine(async () => (await query(ENGINE)).state.blackout).toBe(true);
  await expectStrip(DARK, "after the button of the controller");

  controller.press(lowerKey(3));
  controller.release(lowerKey(3));
  await afterEngine(async () => (await query(ENGINE)).state.blackout).toBe(false);
  expect(await send(ENGINE, "Record")).toHaveProperty("Started");
  await send(ENGINE, { StopStack: { stack: 1 } });

  await actionOf(page, "Map controls").click();
  await expect(widgetOf(page, "Controller").getByRole("option", { name: "Below 3", exact: true })).toContainText("Blackout");
  // A cue stack goes from the Library to a button of the controller, and this button plays it.
  const stack = widgetOf(page, "Library").getByRole("option", { name: "Cue stack 1", exact: true });
  const target = widgetOf(page, "Controller").getByRole("option", { name: "Below 5", exact: true });
  await drag(page, await middleOf(stack), await middleOf(target));
  await expect(target).toContainText("Cue stack 1");
  await expectStrip(DARK, "before the button of the cue stack");
  controller.press(lowerKey(5));
  controller.release(lowerKey(5));
  await expect(input).toContainText("Below 5");
  await afterEngine(async () => (await query(ENGINE)).state.plays.map(({ stack }) => stack)).toEqual([1]);
  await expectStrip(FULL, "the button of the controller plays the cue stack");
  await target.click();
  await actionOf(page, "Remove mapping").click();
  await afterEngine(async () => (await query(ENGINE)).mappings.map(({ control }) => control)).toEqual(["Below 3"]);
  await widgetOf(page, "Controller").getByRole("option", { name: "Below 3", exact: true }).click();
  await actionOf(page, "Remove mapping").click();
  await afterEngine(async () => (await query(ENGINE)).mappings).toEqual([]);
});
