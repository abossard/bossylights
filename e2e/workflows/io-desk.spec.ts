import type { Page } from "@playwright/test";
import { query, send } from "../api";
import { lowerKey, padAt, rightKey } from "../controller";
import type { Network } from "../ddp";
import { litOf } from "../delta";
import { actionOf, drag, lineOf, middleOf, openDesk, widgetOf } from "../desk";
import { type Clock, expect, test } from "../engine";
import { afterEmitted, afterEngine, afterFrames, afterPicture } from "../settled";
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
/** Each output of the engine sends these universes. The engine got the change, and a changed output takes it with its next frame. */
async function expectUniverses(engine: string, clock: Clock, universes: number[][], why?: string) {
  await afterEngine(async () => (await query(engine)).show_id, why).toBeDefined();
  await clock.advance(NEXT_FRAMES_MS);
  await afterPicture(engine, ({ project }) => project.outputs.flatMap((output) => (output && "Kind" in output ? [output.Kind.universes] : [])), why).toEqual(universes);
}

test("I/O: the operator adds a device of the network, drags a universe to it, connects a DMX USB Pro with Connect, disconnects both and takes it back, and the devices show the DMX values", async ({ page, engine: ENGINE, adapters, network, clock, frames }) => {
  const [strip, other] = [await network.plug("Strip"), await network.plug("Bar")];
  const usb = await plugWidget(adapters, "EN000001");
  expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture: MOVER } }, intensity: 65535 } })).toHaveProperty("Grabbed");
  const expectStrip = async (lit: Record<string, number>, why: string) => { await clock.advance(NEXT_FRAMES_MS); await afterFrames(frames.log, () => litOf(1, strip.last()?.channels ?? []), why).toEqual(lit); };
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
  await expectUniverses(ENGINE, clock, [[1]], "after the drag");
  await expectStrip(FULL, "after the drag");
  await expect(widgetOf(page, "I/O details")).toContainText("Connected");

  // Universe 2 with Command 1 more: the output then has both.
  await universe(page, 2).click();
  await actionOf(page, "Connect").click();
  await expect(lineOf(page)).toContainText("Press an output");
  await led.click();
  await expectUniverses(ENGINE, clock, [[1, 2]]);

  // The adapter shows with no universe while it is plugged in. Enter starts the line, an arrow goes to an output, and Enter ends it.
  const pro = outputs(page).getByRole("option", { name: /^DMX USB Pro/ });
  await expect(pro).toContainText("No universe");
  await universe(page, 1).click();
  await page.keyboard.press("Enter");
  await expect(led).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(pro).toBeFocused();
  await page.keyboard.press("Enter");
  await expectUniverses(ENGINE, clock, [[1, 2], [1]]);
  await clock.advance(NEXT_FRAMES_MS);
  await afterEmitted(usb.messages, "message", () => usb.last(6)?.[6], "the adapter gets 1/6").toBe(255);

  await pro.getByRole("button", { name: "Disconnect universe 1", exact: true }).click();
  await expectUniverses(ENGINE, clock, [[1, 2]]);
  await expect(pro, "the adapter stays in the list").toContainText("No universe");
  await led.click();
  await actionOf(page, "Disconnect").click();
  await expectUniverses(ENGINE, clock, [[]]);
  await page.keyboard.press("Meta+z");
  await expectUniverses(ENGINE, clock, [[1, 2]], "Undo");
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
  await expectUniverses(ENGINE, clock, [[2], [1]], "only the other device has universe 1");
  await clock.advance(NEXT_FRAMES_MS);
  await afterFrames(frames.log, () => litOf(1, other.last()?.channels ?? []), "the other device").toEqual(FULL);
  await outputs(page).getByRole("option", { name: "LED controller", exact: true }).last().click();
  await actionOf(page, "Remove output").click();
  await expectUniverses(ENGINE, clock, [[2]]);
});

test("I/O: the desk shows what the MIDI controller sends, and the operator gives Blackout to a button", async ({ page, engine: ENGINE, network, midi, clock, frames }) => {
  const strip = await network.plug("Strip");
  expect(await send(ENGINE, { AddOutput: { kind: { Ddp: { address: strip.address, color: "Rgbw" } }, universes: [1] } })).toBe("Accepted");
  expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture: MOVER } }, intensity: 65535 } })).toHaveProperty("Grabbed");
  const expectStrip = async (lit: Record<string, number>, why: string) => { await clock.advance(NEXT_FRAMES_MS); await afterFrames(frames.log, () => litOf(1, strip.last()?.channels ?? []), why).toEqual(lit); };
  const heard = page.waitForEvent("websocket", (socket) => socket.url().endsWith("/controller"));
  await openDesk(page, ENGINE, "I/O");
  await heard;
  const controller = await midi.connect();
  const input = widgetOf(page, "Inputs").getByRole("option", { name: "APC mini mk2", exact: true });
  const found = widgetOf(page, "Inputs").getByRole("region", { name: "Found", exact: true });
  await expect(found, "the desk proposes the profile that fits the port").toContainText("APC mini mk2 Control");
  await expect(input, "nothing uses the controller").toHaveCount(0);
  await afterEngine(async () => (await query(ENGINE)).controller.devices.map(({ state, profile, input }) => ({ state, profile, input }))).toEqual([{ state: "Found", profile: "APC mini mk2", input: null }]);
  expect(controller.told(), "the LEDs of a controller that nothing uses").toBe(0);
  await found.getByRole("button", { name: "Add APC mini mk2", exact: true }).click();
  await expect(input).toHaveAttribute("aria-selected", "true");
  await afterEmitted(controller.leds, "led", () => controller.lit()[rightKey(1)]).toBe("on");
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

/** The DMX values of the strip after the next frames. By hand from the garage show: Blackout takes the light away, and the Color macro stays at its rest. */
async function stripWith(network: Network, ENGINE: string) {
  const strip = await network.plug("Strip");
  expect(await send(ENGINE, { AddOutput: { kind: { Ddp: { address: strip.address, color: "Rgb" } }, universes: [1] } })).toBe("Accepted");
  expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture: MOVER } }, intensity: 65535 } })).toHaveProperty("Grabbed");
  return strip;
}

test("I/O: 2 controllers of the same kind have their own functions and pages. One that is unplugged stays with its mappings, and works again when it comes back", async ({ page, engine: ENGINE, network, midi, clock, frames }) => {
  const strip = await stripWith(network, ENGINE);
  const expectStrip = async (lit: Record<string, number>, why: string) => { await clock.advance(NEXT_FRAMES_MS); await afterFrames(frames.log, () => litOf(1, strip.last()?.channels ?? []), why).toEqual(lit); };
  await openDesk(page, ENGINE, "I/O");
  const [left, right] = [await midi.connect("APC mini mk2", 11), await midi.connect("APC mini mk2", 12)];
  const inputs = widgetOf(page, "Inputs");
  const input = (name: string) => inputs.getByRole("option", { name, exact: true });
  await inputs.getByRole("checkbox", { name: "Select APC mini mk2", exact: true }).first().click();
  await inputs.getByRole("checkbox", { name: "Select APC mini mk2", exact: true }).last().click();
  await inputs.getByRole("button", { name: "Add 2 selected", exact: true }).click();
  await expect(input("APC mini mk2")).toContainText("MIDI controller");
  await expect(input("APC mini mk2 2")).toContainText("MIDI controller");

  // He gives the left one a name, and Blackout to its first button below the pads.
  const details = widgetOf(page, "I/O details");
  await input("APC mini mk2").click();
  await details.getByRole("textbox", { name: "Name", exact: true }).fill("Left pads");
  await details.getByRole("textbox", { name: "Name", exact: true }).press("Enter");
  await expect(input("Left pads")).toHaveAttribute("aria-selected", "true");
  left.tap(lowerKey(1));
  await details.getByRole("combobox", { name: /^Function / }).click();
  await page.getByRole("option", { name: "Blackout", exact: true }).click();
  await expect(details.getByRole("table", { name: "Your mappings", exact: true })).toContainText("Below 1");
  await expectStrip(FULL, "before the button");
  right.tap(lowerKey(1));
  await expect(input("APC mini mk2 2")).toContainText("Below 1");
  await expectStrip(FULL, "the same button of the other controller has no function");
  left.press(lowerKey(1));
  await afterPicture(ENGINE, ({ state }) => state.blackout).toBe(true);
  await expectStrip(DARK, "the button of the left controller");

  // The right one keeps Page 1. A press on a page button of the left one turns only the page of the desk.
  expect(await send(ENGINE, "AddPage")).toBe("Accepted");
  await input("APC mini mk2 2").click();
  await details.getByRole("combobox", { name: /^Page / }).click();
  await page.getByRole("option", { name: /^Always .*1$/ }).click();
  left.tap(rightKey(2));
  await afterEmitted(left.leds, "led", () => [left.lit()[rightKey(1)], left.lit()[rightKey(2)]].join(), "the left one shows Page 2").toMatch(/on$/);
  const pageOf = async () => (await query(ENGINE)).controller.devices.map(({ page }) => page);
  await afterEngine(pageOf).toEqual([null, 1]);

  // The cable of the left one goes: its record and its mapping stay.
  await left.unplug();
  await expect(input("Left pads")).toContainText("Not connected");
  await afterPicture(ENGINE, ({ state }) => state.blackout, "the button that he held ends with the cable").toBe(false);
  await expectStrip(FULL, "without the left controller");
  expect((await query(ENGINE)).mappings.map(({ input, control }) => ({ input, control }))).toEqual([{ input: 1, control: "Below 1" }]);
  const again = await midi.connect("APC mini mk2", 11);
  await expect(input("Left pads")).toContainText("Right 2");
  again.tap(lowerKey(1));
  await afterPicture(ENGINE, ({ state }) => state.blackout).toBe(true);
  await expectStrip(DARK, "the left controller works again");
  expect(right.lit()[padAt(1, 1)]).toBeUndefined();
});

test("I/O: a controller that no profile fits works with Generic MIDI, and the operator selects another profile and loads a profile file", async ({ page, engine: ENGINE, network, midi, clock, frames }) => {
  const strip = await stripWith(network, ENGINE);
  const expectStrip = async (lit: Record<string, number>, why: string) => { await clock.advance(NEXT_FRAMES_MS); await afterFrames(frames.log, () => litOf(1, strip.last()?.channels ?? []), why).toEqual(lit); };
  await openDesk(page, ENGINE, "I/O");
  const box = await midi.connect("Foo Box");
  const inputs = widgetOf(page, "Inputs");
  await expect(inputs.getByRole("region", { name: "Found", exact: true })).toContainText("No profile fits");
  await inputs.getByRole("button", { name: "Add Foo Box", exact: true }).click();
  const input = inputs.getByRole("option", { name: "Foo Box", exact: true });
  await expect(input).toContainText("MIDI controller");

  // Note 36 on channel 2 gets Blackout, and the same note on channel 1 does nothing.
  box.send(0x91, 36, 127, 0x81, 36, 0);
  const details = widgetOf(page, "I/O details");
  await expect(details.getByRole("heading", { name: "Note 36, channel 2", exact: true })).toBeVisible();
  await details.getByRole("combobox", { name: /^Function / }).click();
  await page.getByRole("option", { name: "Blackout", exact: true }).click();
  const blackout = async (on: boolean) => afterPicture(ENGINE, ({ state }) => state.blackout).toBe(on);
  await expect(details.getByRole("table", { name: "Your mappings", exact: true })).toContainText("Note 36, channel 2");
  box.send(0x90, 36, 127, 0x80, 36, 0);
  await expect(input).toContainText("Note 36, value 127, 0");
  await expectStrip(FULL, "the note on the other channel");
  box.send(0x91, 36, 127, 0x81, 36, 0);
  await blackout(true);
  await expectStrip(DARK, "the note with Blackout");
  box.send(0x91, 36, 127, 0x81, 36, 0);
  await blackout(false);

  // A file with an error changes nothing. A correct one has a button for this message, and the mapping goes to it.
  const profile = details.getByRole("button", { name: /^Profile: / });
  const load = async (text: string) => { await profile.click(); await details.getByLabel("Profile file", { exact: true }).setInputFiles({ name: "foo.json", mimeType: "application/json", buffer: Buffer.from(text) }); };
  await load('{ "name": "Foo Box",\n  "controls": 7 }');
  await expect(page.getByRole("status").filter({ hasText: "line 2 has an error" })).toBeVisible();
  await expect(profile).toHaveText("Generic MIDI");
  /** The engine opens the port again for another profile. */
  const opens = () => new Promise<void>((done) => box.leds.once("opened", () => done()));
  let opened = opens();
  await load(JSON.stringify({ name: "Foo Box", controls: [{ name: "Big button", kind: "Key", address: { Note: 36 }, channel: 2 }] }));
  await expect(profile).toHaveText("Foo Box");
  await afterEngine(async () => (await query(ENGINE)).mappings.map(({ control }) => control)).toEqual(["Big button"]);
  await opened;
  box.send(0x91, 36, 127, 0x81, 36, 0);
  await blackout(true);
  await expectStrip(DARK, "the button of the loaded profile");
  box.send(0x91, 36, 127, 0x81, 36, 0);
  await blackout(false);

  // The profile of a known model has no control for this message: the mapping goes, and Undo brings it back.
  await profile.click();
  await details.getByRole("searchbox", { name: "Search a maker or a model", exact: true }).fill("korg nanopad2");
  await details.getByRole("option", { name: "KORG NanoPAD2", exact: true }).click();
  await expect(profile).toHaveText("NanoPAD2");
  await afterEngine(async () => (await query(ENGINE)).mappings).toEqual([]);
  await expect(page.getByRole("status").filter({ hasText: "Kept 0 of 1 mappings" })).toBeVisible();
  opened = opens();
  expect(await send(ENGINE, "Undo")).toBe("Accepted");
  await afterEngine(async () => (await query(ENGINE)).mappings.map(({ control }) => control)).toEqual(["Big button"]);
  await opened;
  box.send(0x91, 36, 127, 0x81, 36, 0);
  await blackout(true);
});
