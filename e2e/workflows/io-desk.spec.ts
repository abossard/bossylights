import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { constants, gunzipSync } from "node:zlib";
import type { Page } from "@playwright/test";
import { query, request, send } from "../api";
import type { Command, Target } from "../../ui/src/engine-api.ts";
import { lowerKey, padAt, rightKey } from "../controller";
import type { Network } from "../ddp";
import { litOf } from "../delta";
import { actionOf, drag, lineOf, middleOf, openDesk, showLayout, widgetOf, WINDOWS } from "../desk";
import { type Clock, expect, test } from "../engine";
import { afterEmitted, afterEngine, afterFrames, afterPicture, answered } from "../settled";
import { plugWidget } from "../widget";

/** In this time each output sends a frame of the last change. */
const NEXT_FRAMES_MS = 40;
/** By hand from the garage show: the Mover is at 1/1. Its dimmers are 1/6 and 1/14, and its Color macro at 1/21 rests at 5. With an intensity and no colour it is white: 1/19. */
const MOVER = 1;
const FULL = { "1/1": 128, "1/3": 128, "1/6": 255, "1/14": 255, "1/19": 255, "1/21": 5, "1/31": 128, "1/33": 96 };
const DARK = { "1/1": 128, "1/3": 128, "1/21": 5, "1/31": 128, "1/33": 96 };
/** Blackout, or the Grand Master at 0: both dimmers of the Mover are 0, so it gives no light. Its White stays, as each colour does. */
const BLACKOUT = { ...DARK, "1/19": 255 };

test.use({ sessionLogs: async ({}, use, info) => use(info.outputPath("events")) });

/** The names of the commands in the list of events in `folder`. The file is not complete while the engine runs. */
function listedCommands(folder: string): string[] {
  const [file] = readdirSync(folder);
  const lines = gunzipSync(readFileSync(join(folder, file!)), { finishFlush: constants.Z_SYNC_FLUSH }).toString().split("\n").filter(Boolean);
  const pressed = lines.flatMap((line) => { const { press } = JSON.parse(line) as { press?: string }; return press ? [JSON.parse(press)] : []; });
  return pressed.flatMap(({ Send, Do }) => (Do ? [Object.values(Do)[0] as string] : Send ? [typeof Send.command === "string" ? Send.command : Object.keys(Send.command)[0]!] : []));
}

const outputs = (page: Page) => widgetOf(page, "Connections").getByRole("listbox", { name: "Outputs", exact: true });
const universe = (page: Page, number: number) => widgetOf(page, "Connections").getByRole("option", { name: `Universe ${number}`, exact: true });
const endOf = (page: Page, number: number) => widgetOf(page, "Connections").getByRole("button", { name: `Connect universe ${number}`, exact: true });
/** Each output of the engine sends these universes. The answer to the change comes when each device is open, and a changed output takes the change with its next frame. */
async function expectUniverses(page: Page, engine: string, clock: Clock, universes: number[][], why?: string) {
  const wished = async () => {
    const reply = await request(engine, "Things");
    const things = typeof reply === "object" && "Things" in reply ? reply.Things.things : [];
    return things.flatMap(({ is }) => ("Output" in is ? [is.Output] : [])).sort((a, b) => a.number - b.number).map((output) => output.universes);
  };
  await afterEngine(wished, why).toEqual(universes);
  await answered(page);
  await clock.advance(NEXT_FRAMES_MS);
  await afterPicture(engine, ({ project }) => project.outputs.flatMap((output) => (output && "Kind" in output ? [output.Kind.universes] : [])), why).toEqual(universes);
}

test("I/O: the operator adds a device of the network, drags a universe to it, connects a DMX USB Pro with Connect, disconnects both and takes it back, and the devices show the DMX values", async ({ page, engine: ENGINE, adapters, network, clock, frames }) => {
  const [strip, other, node] = [await network.plug("Strip"), await network.plug("Bar"), await network.plug("Stage node", 292)];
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
  const led = outputs(page).getByRole("option", { name: "Strip", exact: true });
  await expect(led).toHaveAttribute("aria-selected", "true");
  await expect(led).toContainText("No universe");
  await drag(page, await middleOf(endOf(page, 1)), await middleOf(led));
  await expectUniverses(page, ENGINE, clock, [[1]], "after the drag");
  await expectStrip(FULL, "after the drag");
  await expect(widgetOf(page, "I/O details")).toContainText("Connected");
  // Universe 1 of the garage show has moving heads and dimmed lamps: an LED controller shows their channels as colours.
  for (const where of [led, widgetOf(page, "I/O details")]) await expect(where).toContainText("Not an LED pixel fixtureMover, 4 moreChannels shown ascolours");

  // Universe 2 with Command 1 more: the output then has both.
  await universe(page, 2).click();
  await actionOf(page, "Connect").click();
  await expect(lineOf(page)).toContainText("Click an output");
  await led.click();
  await expectUniverses(page, ENGINE, clock, [[1, 2]]);

  // The adapter shows with no universe while it is plugged in. Enter starts the line, an arrow goes to an output, and Enter ends it.
  const pro = outputs(page).getByRole("option", { name: /^DMX USB Pro/ });
  await expect(pro).toContainText("No universe");
  await expect(pro).toContainText("EN000001");
  await universe(page, 1).click();
  await page.keyboard.press("Enter");
  await expect(led).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(pro).toBeFocused();
  await page.keyboard.press("Enter");
  await expectUniverses(page, ENGINE, clock, [[1, 2], [1]]);
  await clock.advance(NEXT_FRAMES_MS);
  await afterEmitted(usb.messages, "message", () => usb.last(6)?.[6], "the adapter gets 1/6").toBe(255);

  await pro.getByRole("button", { name: "Disconnect universe 1", exact: true }).click();
  await expectUniverses(page, ENGINE, clock, [[1, 2]]);
  await expect(pro, "the adapter stays in the list").toContainText("No universe");
  // Find: the fixtures of universe 1 blink in white over the show, and the state of the rig says it. Stop all ends it. By hand from the garage show: the UV wash at 1/27 is dark. Full is 255, and 5 % of 65 535 has the high byte 12.
  await universe(page, 1).click();
  await page.keyboard.press("f");
  await expect(page.locator(".w-rig")).toContainText("Find: on");
  const uv = async () => { await clock.advance(NEXT_FRAMES_MS); return strip.last()?.channels[26] ?? 0; };
  await expect.poll(uv, "the bright part of a round").toBe(255);
  await expect.poll(uv, "the dim part of a round").toBe(12);
  await page.keyboard.press("Meta+.");
  await expect(page.locator(".w-rig")).not.toContainText("Find");
  await expectStrip(FULL, "after Stop all");

  await led.click();
  // By hand: 512 channels of universe 1, then the 80 pixels of LED Matrix line 1 with 4 channels each, are 832 channels, which are 208 RGBW LEDs.
  await expect(widgetOf(page, "I/O details").locator('dt:text-is("LEDs in use") + dd')).toHaveText("1 to 208");
  await expect(widgetOf(page, "I/O details").locator('dt:text-is("Manufacturer") + dd')).toHaveText("Bossylights test");
  const withUniverse2 = { ...FULL, "2/1": 200 };
  await send(ENGINE, { SetChannel: { channel: { universe: 2, address: 1 }, value: 200 } });
  await expectStrip(withUniverse2, "both universes");
  await actionOf(page, "Disconnect").click();
  await expectUniverses(page, ENGINE, clock, [[]]);
  await expectStrip({}, "after Disconnect, each universe is 0");
  await expect(widgetOf(page, "I/O details").locator('dt:text-is("State") + dd')).toHaveText("No universe");
  await page.keyboard.press("Meta+z");
  await expectUniverses(page, ENGINE, clock, [[1, 2]], "Undo");
  await expect(widgetOf(page, "I/O details").locator('dt:text-is("State") + dd')).toHaveText("Connected");
  await expectStrip(withUniverse2, "after Undo");

  // The operator types the address of the other device, gives it universe 1 with the choice of the output, and removes it.
  await page.keyboard.press("n");
  const details = widgetOf(page, "I/O details");
  await expect(details.getByLabel("IP address", { exact: true })).toBeFocused();
  // Add beside the field is off until the address is complete. A press on it keeps the text in the field.
  const add = details.getByRole("button", { name: "Add", exact: true });
  await page.keyboard.type("192.168.1");
  await expect(add).toHaveAttribute("aria-disabled", "true");
  await expect(add).toContainText("Not complete");
  await add.click({ force: true });
  await expect(details.getByLabel("IP address", { exact: true })).toHaveValue("192.168.1");
  await page.keyboard.press("Enter");
  await expect(details).toContainText("IP address, example");
  await page.screenshot({ path: "harness/out/ui/t354-add-off.png" });
  await details.getByLabel("IP address", { exact: true }).fill(other.address);
  await page.screenshot({ path: "harness/out/ui/t354-add.png" });
  await add.click();
  // The output has the name of its device. The operator gives it another one.
  await expect(outputs(page).getByRole("option", { name: "Bar", exact: true })).toHaveCount(1);
  await outputs(page).getByRole("option", { name: "Bar", exact: true }).click();
  await page.keyboard.press("w");
  await expect(details.getByLabel("Name", { exact: true })).toBeFocused();
  await details.getByLabel("Name", { exact: true }).fill("Wall");
  await page.keyboard.press("Enter");
  await expect(outputs(page).getByRole("option", { name: "Wall", exact: true })).toHaveCount(1);
  await universe(page, 1).click();
  await details.getByRole("combobox", { name: /^Output / }).click();
  await page.getByRole("option", { name: `Wall, ${other.address}`, exact: true }).click();
  await expectUniverses(page, ENGINE, clock, [[2], [1]], "only the other device has universe 1");
  await clock.advance(NEXT_FRAMES_MS);
  await afterFrames(frames.log, () => litOf(1, other.last()?.channels ?? []), "the other device").toEqual(FULL);
  await outputs(page).getByRole("option", { name: "Wall", exact: true }).click();
  const rgb = details.getByRole("radio", { name: "RGB", exact: true });
  await rgb.click();
  await expectUniverses(page, ENGINE, clock, [[2], [1]], "as RGB");
  // The same output as Art-Net: its universes go out from Art-Net universe 7.
  await details.getByRole("radio", { name: "Art-Net", exact: true }).click();
  const first = details.getByLabel("First Art-Net universe", { exact: true });
  await expect(first).toHaveValue("0");
  await expectUniverses(page, ENGINE, clock, [[2], [1]], "as Art-Net");
  await first.fill("32768");
  await page.keyboard.press("Enter");
  await expect(details).toContainText("Maximum: 32767");
  await first.fill("7");
  await page.keyboard.press("Enter");
  await expect(details.getByRole("row", { name: "1 7", exact: true })).toHaveCount(1);
  await expect(outputs(page).getByRole("option", { name: "Wall", exact: true })).toContainText("Art-Net");
  await expectUniverses(page, ENGINE, clock, [[2], [1]], "as Art-Net universe 7");
  await afterFrames(frames.log, () => litOf(1, other.artNet.get(7) ?? []), "universe 1 as Art-Net universe 7").toEqual(FULL);
  // The output kept its pixel format while it sent Art-Net.
  await details.getByRole("radio", { name: "DDP", exact: true }).click();
  await expect(rgb).toBeChecked();
  await expectUniverses(page, ENGINE, clock, [[2], [1]], "as DDP again");
  await actionOf(page, "Remove output").click();
  await expectUniverses(page, ENGINE, clock, [[2]]);

  // An Art-Net node is under Found with its name. The output gets its type and the universe of its first port.
  await expect(found).toContainText("Stage node");
  await found.getByRole("button", { name: `Add ${node.address}`, exact: true }).click();
  await expect(details.getByLabel("First Art-Net universe", { exact: true })).toHaveValue("292");
  await drag(page, await middleOf(endOf(page, 1)), await middleOf(outputs(page).getByRole("option", { name: "Stage node", exact: true })));
  await expectUniverses(page, ENGINE, clock, [[2], [1]], "the node");
  await afterFrames(frames.log, () => litOf(1, node.artNet.get(292) ?? []), "universe 1 at the node").toEqual(FULL);
  await expect(details).toContainText("Connected");
});

test("I/O: a new panel of 32 x 16: 1 drag connects all its universes, Shift only 1, the warning names each one with a channel of it, and the DDP device gets each of the 512 LEDs in its row", async ({ page, engine: ENGINE, network, clock, frames, show }) => {
  const matrix = await network.plug("Matrix");
  expect(await request(ENGINE, { NewShow: { path: join(dirname(show), "Panel.bossylights") } })).toBe("Accepted");
  await openDesk(page, ENGINE, "Patch");
  const library = widgetOf(page, "Fixture library");
  await library.getByRole("searchbox", { name: "Search the library", exact: true }).fill("32x16");
  await library.getByRole("option", { name: "Pixel panel", exact: true }).click();
  await actionOf(page, "Add").click();
  const patched = async () => (await query(ENGINE)).patch.map(({ channels }) => channels);
  await afterEngine(patched, "a new panel has 4 channels for each pixel").toEqual([2048]);
  // 512 pixels with 3 channels, and only full pixels in a universe: universes 1 to 3 have 170 pixels each, and universe 4 has the last 2.
  const rgb = widgetOf(page, "Fixture details").getByRole("radiogroup", { name: "Colour order", exact: true }).getByRole("radio", { name: "RGB", exact: true });
  await rgb.click();
  await afterEngine(patched, "the panel of the show as RGB").toEqual([1536]);

  await showLayout(page, "I/O");
  await widgetOf(page, "Connections").getByRole("button", { name: `Add ${matrix.address}`, exact: true }).click();
  const output = outputs(page).getByRole("option", { name: "Matrix", exact: true });
  // Before the drop, the output says which universes it gets. With Shift it gets only the one of the drag.
  const dragTo = async (from: number, says: string) => drag(page, await middleOf(endOf(page, from)), await middleOf(output), () => expect(output).toContainText(says));
  await page.keyboard.down("Shift");
  await dragTo(1, "Click to connect");
  await page.keyboard.up("Shift");
  await expectUniverses(page, ENGINE, clock, [[1]], "with Shift");
  await expect(page.locator(".w-rig")).toContainText("Universes 2 to 4");

  // Back to the new panel with RGBW, and no universe at the output.
  await page.keyboard.press("Meta+z");
  await expectUniverses(page, ENGINE, clock, [[]]);
  await showLayout(page, "Patch");
  await widgetOf(page, "Fixture details").getByRole("radiogroup", { name: "Colour order", exact: true }).getByRole("radio", { name: "RGBW", exact: true }).click();
  await afterEngine(patched, "the panel as RGBW again").toEqual([2048]);
  await showLayout(page, "I/O");
  await dragTo(2, "Universes 1 to 4");
  await expectUniverses(page, ENGINE, clock, [[1, 2, 3, 4]], "the whole panel");
  await page.keyboard.press("Meta+z");
  await expectUniverses(page, ENGINE, clock, [[]], "1 step of Undo");
  // The same with the keys: a selected universe and Connect.
  await universe(page, 3).click();
  await actionOf(page, "Connect").click();
  await expect(output).toContainText("Universes 1 to 4");
  await output.click();
  await expectUniverses(page, ENGINE, clock, [[1, 2, 3, 4]], "Connect of universe 3");

  // The left half of the panel is red and the right half is blue. The lights of a panel are its pixels, row by row from the top left, and an LED matrix takes its LEDs in the same order.
  const [{ first }] = (await query(ENGINE)).patch;
  const paint = async (target: Target, red: number, blue: number) =>
    expect(await send(ENGINE, { SetColour: { target, red, green: 0, blue } })).toHaveProperty("Grabbed");
  expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture: 1 } }, intensity: 65535 } })).toHaveProperty("Grabbed");
  await paint({ Fixture: { fixture: 1 } }, 0, 65535);
  for (let row = 0; row < 16; row++) for (let column = 0; column < 16; column++) await paint({ Light: { light: first + row * 32 + column } }, 65535, 0);
  const halves = Array.from({ length: 512 }, (_, led) => (led % 32 < 16 ? [255, 0, 0, 0] : [0, 0, 255, 0])).flat();
  await clock.advance(NEXT_FRAMES_MS);
  await afterFrames(frames.log, () => matrix.last()?.channels, "the DDP data of all 512 LEDs").toEqual(halves);
});

test("I/O: the desk shows what the MIDI controller sends, and the operator gives Blackout to a button", async ({ page, engine: ENGINE, network, midi, clock, frames }) => {
  const strip = await network.plug("Strip");
  expect(await send(ENGINE, { AddOutput: { kind: { Ddp: { address: strip.address, color: "Rgbw" } }, universes: [1] } })).toBe("Accepted");
  expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture: MOVER } }, intensity: 65535 } })).toHaveProperty("Grabbed");
  const expectStrip = async (lit: Record<string, number>, why: string) => { await clock.advance(NEXT_FRAMES_MS); await afterFrames(frames.log, () => litOf(1, strip.last()?.channels ?? []), why).toEqual(lit); };
  const heard = page.waitForEvent("websocket", (socket) => new URL(socket.url()).pathname === "/controller");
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
  // The head gives no light while its 2 dimmers, 1/6 and 1/14, are 0. Its White stays, as each colour does in Blackout.
  await clock.advance(NEXT_FRAMES_MS);
  await afterFrames(frames.log, () => [6, 14].map((channel) => strip.last()?.channels[channel - 1]), "after the button of the controller").toEqual([0, 0]);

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

  // A fader controls its level only from the level of now on. Until then the desk says in which direction it must go.
  controller.move(9, 64);
  await expect(details).toContainText("Fader 9: move up to 100% · For: Grand Master");
  expect((await query(ENGINE)).controller.devices[0]?.waits).toEqual([{ control: "Fader 9", sets: "GrandMaster", level: 255, up: true }]);
  controller.move(9, 127);
  await expect(details).not.toContainText("For: Grand Master");

  // A button of the controller opens a layout.
  await widgetOf(page, "Controller").getByRole("option", { name: "Below 6", exact: true }).click();
  await details.getByRole("combobox", { name: /^Function / }).click();
  await page.getByRole("option", { name: "Screen", exact: true }).click();
  await details.getByRole("combobox", { name: /^Screen / }).click();
  await page.getByRole("option", { name: "Stage", exact: true }).click();
  await afterEngine(async () => (await query(ENGINE)).mappings.find(({ control }) => control === "Below 6")?.action).toEqual({ Layout: { name: "Stage" } });
  controller.press(lowerKey(6));
  controller.release(lowerKey(6));
  await expect(widgetOf(page, "Stage details")).toBeVisible();

  // The same with the mouse, from the Library to the button. A fader function on a button says where it goes.
  await showLayout(page, "I/O");
  const library = widgetOf(page, "Library");
  const seventh = widgetOf(page, "Controller").getByRole("option", { name: "Below 7", exact: true });
  const dragOf = async (name: string) => { await library.getByRole("searchbox").fill(name); await drag(page, await middleOf(library.getByRole("option", { name, exact: true })), await middleOf(seventh)); };
  await dragOf("Grand Master");
  await expect(lineOf(page)).toContainText("Put it on a fader");
  await dragOf("Screen Show");
  await expect(seventh).toContainText("Show");
  controller.press(lowerKey(7));
  controller.release(lowerKey(7));
  await expect(widgetOf(page, "Page")).toBeVisible();

  // A press on the controller shows at once as one of the mouse does: 40 ms after each press the line below the name of its button says what it did. Each 2nd press comes in the rest after the one before it.
  expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture: MOVER } }, intensity: 32768 } })).toHaveProperty("Grabbed");
  expect(await send(ENGINE, { RecordCue: { stack: 1 } })).toBe("Accepted");
  await send(ENGINE, { StopStack: { stack: 1 } });
  const button = widgetOf(page, "Page").getByRole("option", { name: "Cue stack 1", exact: true });
  await clock.advance(1000);
  await expect(button).toContainText("2 cues");
  const [column, row] = (await query(ENGINE)).buttons.find((each) => each.stack === 1)!.cell;
  for (const says of ["Cue 1 of 2", "2 cues", "Cue 1 of 2", "2 cues"]) {
    controller.tap(padAt(column, row));
    await clock.advance(40);
    await expect(button, `${says}, 40 ms after the pad`).toContainText(says, { timeout: 2000 });
  }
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
  const marked = inputs.getByRole("region", { name: "Found", exact: true }).locator("[data-pressed]");
  await Promise.all([left.opened, right.opened]);
  await expect(marked).toHaveCount(0);
  right.tap(padAt(1, 1));
  await expect(marked).toContainText("APC mini mk2 2");
  await expect(marked).toContainText("Pressed last");
  left.tap(lowerKey(1));
  await expect(marked).not.toContainText("APC mini mk2 2");
  await expect(marked).toHaveCount(1);
  await expectStrip(FULL, "a press under Found");
  expect((await query(ENGINE)).state).toMatchObject({ blackout: false, plays: [] });
  expect([left.told(), right.told()]).toEqual([0, 0]);
  await inputs.getByRole("checkbox", { name: "Select APC mini mk2", exact: true }).click();
  await inputs.getByRole("checkbox", { name: "Select APC mini mk2 2", exact: true }).click();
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
  await expectStrip(BLACKOUT, "the button of the left controller");

  // The right one keeps Page 1. A press on a page button of the left one turns only the page of the desk.
  expect(await send(ENGINE, "AddPage")).toBe("Accepted");
  await input("APC mini mk2 2").click();
  await details.getByRole("combobox", { name: /^Page / }).click();
  await page.getByRole("option", { name: /1 only$/ }).click();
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
  await expectStrip(BLACKOUT, "the left controller works again");
  expect(right.lit()[padAt(1, 1)]).toBeUndefined();

  // The ports of 2 controllers of the same kind have the same name, so the list also names the controller of each one.
  await midi.connect("APC mini mk2", 13);
  await input("APC mini mk2 2").click();
  await details.getByRole("combobox", { name: /^Port / }).click();
  await expect(page.getByRole("listbox").last().getByRole("option")).toHaveText(["APC mini mk2 2", "APC mini mk2"]);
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
  await expectStrip(BLACKOUT, "the note with Blackout");
  box.send(0x91, 36, 127, 0x81, 36, 0);
  await blackout(false);

  // A file with an error changes nothing. A correct one has a button for this message, and the mapping goes to it.
  const profile = details.getByRole("button", { name: /^Profile: / });
  const load = async (text: string) => { await profile.click(); await details.getByLabel("Profile file", { exact: true }).setInputFiles({ name: "foo.json", mimeType: "application/json", buffer: Buffer.from(text) }); };
  await load('{ "name": "Foo Box",\n  "controls": 7 }');
  await expect(page.getByRole("status").filter({ hasText: "MIDI profile error: line 2" })).toBeVisible();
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
  await expectStrip(BLACKOUT, "the button of the loaded profile");
  box.send(0x91, 36, 127, 0x81, 36, 0);
  await blackout(false);

  // The profile of a known model has no control for this message: the mapping goes, and Undo brings it back.
  await profile.click();
  await details.getByRole("searchbox", { name: "Search a manufacturer or a model", exact: true }).fill("korg nanopad2");
  opened = opens();
  await details.getByRole("option", { name: "KORG NanoPAD2", exact: true }).click();
  await expect(profile).toHaveText("NanoPAD2");
  await afterEngine(async () => (await query(ENGINE)).mappings).toEqual([]);
  await expect(page.getByRole("status").filter({ hasText: "Mappings kept: 0 of 1" })).toBeVisible();
  await opened;
  opened = opens();
  expect(await send(ENGINE, "Undo")).toBe("Accepted");
  await afterEngine(async () => (await query(ENGINE)).mappings.map(({ control }) => control)).toEqual(["Big button"]);
  await opened;
  box.send(0x91, 36, 127, 0x81, 36, 0);
  await blackout(true);
});

/** Gives the control that the operator used last this function, in I/O details. */
async function giveFunction(page: Page, name: string, group?: string) {
  const details = widgetOf(page, "I/O details");
  await details.getByRole("combobox", { name: /^Function / }).click();
  await page.getByRole("option", { name, exact: true }).click();
  if (group === undefined) return;
  await details.getByRole("combobox", { name: /^Group / }).click();
  await page.getByRole("option", { name: group, exact: true }).click();
}

test("I/O: controls of the controller do Go, Back, Stop, Stop all, Release, the next page and a group, down to the DMX values", async ({ page, engine: ENGINE, network, midi, clock, frames, sessionLogs }) => {
  // VirtualDJ connects: the list of events has its file from then on.
  expect((await fetch(`http://${ENGINE}/test/os2l?time=0`, { method: "POST", body: "\n" })).ok).toBe(true);
  const strip = await stripWith(network, ENGINE);
  const expectStrip = async (lit: Record<string, number>, why: string) => { await clock.advance(NEXT_FRAMES_MS); await afterFrames(frames.log, () => litOf(1, strip.last()?.channels ?? []), why).toEqual(lit); };
  const accepted = async (command: Command) => expect(await send(ENGINE, command)).toBe("Accepted");
  // Cue stack 1 has 2 cues: full, then half. By hand: the dimmers of the Mover have 1 channel, and 50% is 128.
  const HALF = { "1/1": 128, "1/3": 128, "1/6": 128, "1/14": 128, "1/19": 255, "1/21": 5, "1/31": 128, "1/33": 96 };
  expect(await send(ENGINE, "Record")).toHaveProperty("Started");
  expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture: MOVER } }, intensity: 32768 } })).toHaveProperty("Grabbed");
  await accepted({ RecordCue: { stack: 1 } });
  await accepted({ SetTiming: { stack: 1, timing: "Cue" } });
  await accepted({ SetGroup: { name: "Movers", members: [{ Fixture: { fixture: MOVER } }] } });
  await accepted({ Release: { target: null, fade: 0 } });
  await accepted({ StopStack: { stack: 1 } });
  await openDesk(page, ENGINE, "I/O");
  const controller = await midi.plug();
  await widgetOf(page, "Inputs").getByRole("option", { name: "APC mini mk2", exact: true }).click();
  const jobs = ["Go", "Back", "Stop", "Stop all", "Release", "Next page", "Previous page"];
  for (const [at, name] of jobs.entries()) {
    controller.tap(lowerKey(at + 1));
    await expect(widgetOf(page, "I/O details").getByRole("heading", { name: `Below ${at + 1}`, exact: true })).toBeVisible();
    await giveFunction(page, name);
  }
  await afterEngine(async () => (await query(ENGINE)).mappings.length).toBe(jobs.length);
  const [go, back, stop, stopAll, release, next, previous] = jobs.map((_, at) => lowerKey(at + 1)) as [number, number, number, number, number, number, number];
  /** The message shows when the engine did its command. */
  const tap = async (key: number, name = `Below ${key - lowerKey(0)}`) => { controller.tap(key); await expect(widgetOf(page, "Inputs").getByRole("option", { name: "APC mini mk2", exact: true })).toContainText(`${name}, value 127, 0`); };
  await expectStrip(DARK, "before the first press");

  expect(await send(ENGINE, { StartStack: { stack: 1, when: "Now", at_once: true, level: 255 } })).toHaveProperty("Started");
  await expectStrip(FULL, "Cue 1");
  await tap(go);
  await expectStrip(HALF, "Go to Cue 2");
  await tap(back);
  await expectStrip(FULL, "Back to Cue 1");
  // With the press Go, the button of the page works in the same way from a mapped control and from its pad.
  await accepted({ SetButtonPress: { stack: 1, press: "Go" } });
  const { input } = (await query(ENGINE)).mappings[0]!;
  for (const [control, action] of [["Right 7", { Stack: { stack: 1 } }], ["Right 8", { Cell: { page: 1, cell: [1, 1] } }]] as const) await accepted({ MapControl: { input, control, shift: false, action: action as Extract<Command, { MapControl: unknown }>["MapControl"]["action"], press: null, colour: null, ready: null, running: null } });
  await tap(rightKey(7), "Right 7");
  await expectStrip(HALF, "a control mapped to the cue stack: Cue 2");
  await tap(rightKey(8), "Right 8");
  await expectStrip(FULL, "a control mapped to the button: Cue 1");
  await tap(padAt(1, 1), "Pad 1, 1");
  await expectStrip(HALF, "the pad of the button: Cue 2");
  // Each press on the Speed cell gives the cue stack the next speed, from each of its pads and from a mapped control. The pads are steady at Normal, blink quickly at Double and slowly at Half.
  expect(await request(ENGINE, { Change: { edits: [{ Put: { new: 1, is: { Cell: { page: 1, cell: [3, 1], columns: 2, rows: 1, control: { Speed: { stack: 1 } } } } } }] } })).toHaveProperty("Made");
  await accepted({ MapControl: { input, control: "Right 5", shift: false, action: { Cell: { page: 1, cell: [3, 1] } }, press: null, colour: null, ready: null, running: null } });
  await showLayout(page, "Show");
  const speedNamed = (speed: string) => page.getByRole("radiogroup", { name: "Speed of Cue stack 1", exact: true }).getByRole("radio", { name: speed, exact: true });
  const speedLeds = () => [padAt(3, 1), padAt(4, 1)].map((led) => controller.lit()[led]?.replace(/^\d+ /, ""));
  await afterEmitted(controller.leds, "led", speedLeds, "Normal").toEqual(["at 50%", "at 50%"]);
  for (const [key, speed, leds] of [[padAt(3, 1), "Double", "blinks quickly"], [padAt(4, 1), "Half", "blinks slowly"], [rightKey(5), "Normal", "at 50%"]] as const) {
    controller.tap(key);
    await expect(speedNamed(speed)).toBeChecked();
    expect((await query(ENGINE)).speeds.find(({ stack }) => stack === 1)?.speed).toBe(speed);
    await afterEmitted(controller.leds, "led", speedLeds, speed).toEqual([leds, leds]);
  }
  // As a chase with a Hold of 4 s, the cue stack shows the next cue after 2 s at Double.
  await accepted({ StopStack: { stack: 1 } });
  await accepted({ SetTiming: { stack: 1, timing: "Chase" } });
  for (const cue of [1, 2]) await accepted({ SetHold: { stack: 1, cue, seconds: 4 } });
  controller.tap(padAt(3, 1));
  await expect(speedNamed("Double")).toBeChecked();
  expect(await send(ENGINE, { StartStack: { stack: 1, when: "Now", at_once: true, level: 255 } })).toHaveProperty("Started");
  await expectStrip(FULL, "Cue 1 of the chase");
  await clock.advance(2000);
  await expectStrip(HALF, "Cue 2 after 2 s at Double");
  await accepted({ SetTiming: { stack: 1, timing: "Cue" } });
  await showLayout(page, "I/O");
  await actionOf(page, "Map controls").click();
  await expect(widgetOf(page, "Controller").getByRole("option", { name: "Pad 3, 1", exact: true })).toContainText("Speed of Cue stack 1");
  await actionOf(page, "Map controls").click();
  await accepted({ SetButtonPress: { stack: 1, press: "Hybrid" } });
  await tap(stop);
  await expectStrip(DARK, "Stop");
  expect(await send(ENGINE, { StartStack: { stack: 1, when: "Now", at_once: true, level: 255 } })).toHaveProperty("Started");
  await expectStrip(FULL, "the cue stack plays again");
  await tap(stopAll);
  await expectStrip(DARK, "Stop all");
  expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture: MOVER } }, intensity: 65535 } })).toHaveProperty("Grabbed");
  await expectStrip(FULL, "a value in the programmer");
  await tap(release);
  await expectStrip(DARK, "Release");

  await accepted("AddPage");
  const pageNow = ({ controller: now }: { controller: { page: number } | null }) => now?.page;
  const [first, second] = (await query(ENGINE)).pages.map(([, , id]) => id);
  controller.tap(next);
  await afterPicture(ENGINE, pageNow, "Next page").toBe(second);
  controller.tap(previous);
  await afterPicture(ENGINE, pageNow, "Previous page").toBe(first);

  // A group: the window selects it, and a value then goes to its fixture.
  controller.tap(lowerKey(8));
  await expect(widgetOf(page, "I/O details").getByRole("heading", { name: "Below 8", exact: true })).toBeVisible();
  await afterPicture(ENGINE, ({ state }) => state.blackout, "Blackout is the function of the profile").toBe(true);
  controller.tap(lowerKey(8));
  await giveFunction(page, "Group", "Movers");
  await afterEngine(async () => (await query(ENGINE)).mappings.at(-1)?.action).toEqual({ Do: { Group: { group: "Movers" } } });
  controller.tap(lowerKey(8));
  await afterPicture(ENGINE, ({ programmer: now }) => now?.group).toBe("Movers");
  await page.keyboard.press("Meta+2");
  await expect(widgetOf(page, "Selection").getByRole("option", { name: /^Movers/ })).toHaveAttribute("aria-selected", "true");
  // In the layout Programmer the faders set the attribute that shows: first Intensity, and Channels after its key. A fader works after it passes the value of now.
  await afterPicture(ENGINE, ({ controller: now }) => now?.layout, "the engine knows the layout").toBe("Programmer");
  await clock.advance(NEXT_FRAMES_MS);
  controller.move(1, 0, 127);
  await expectStrip(FULL, "the fader of Intensity");
  controller.tap(rightKey(6));
  await clock.advance(NEXT_FRAMES_MS);
  controller.move(1, 0, 127);
  await expectStrip({ ...FULL, "1/1": 255 }, "the fader of channel 1");
  // The list of events has each press on the controller, in the order of the presses and as a request of the window.
  const button = ["PressButton", "ReleaseButton"];
  const cell = ["PressCell", "ReleaseCell"];
  const presses = ["Go", "BackStack", ...button, ...cell, ...cell, ...Array(4).fill("SetSpeed"), "StopAll", "NextPage", "PreviousPage", ...Array(4).fill("Blackout"), "SetProperty", "SetChannels"];
  await expect.poll(() => listedCommands(sessionLogs!).filter((name) => presses.includes(name)), { message: "the list of events", timeout: 5_000 }).toEqual(presses);
});

test("I/O: the LEDs of the controller show a free cell while Record waits, a group master at 0, the open page, Warm white, and the pressed button first", async ({ page, engine: ENGINE, midi, clock }) => {
  const accepted = async (command: Command) => expect(await send(ENGINE, command), JSON.stringify(command)).toBe("Accepted");
  expect(await send(ENGINE, { SetGroup: { name: "Movers", members: [{ Fixture: { fixture: MOVER } }] } })).toBe("Accepted");
  for (const [at, colour] of [{ red: 65535, green: 58195, blue: 47185 }, { red: 65535, green: 65535, blue: 65535 }].entries()) {
    expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture: MOVER } }, intensity: 65535 } })).toHaveProperty("Grabbed");
    expect(await send(ENGINE, "Record")).toHaveProperty("Started");
    await accepted({ StopStack: { stack: at + 1 } });
    await accepted({ SetStackColour: { stack: at + 1, colour } });
  }
  await accepted("AddPage");
  for (const [column, control] of [[4, { GroupMaster: { group: "Movers" } }], [5, { Do: "Record" }]] as const) {
    expect(await request(ENGINE, { Change: { edits: [{ Put: { new: 1, is: { Cell: { page: 1, cell: [column, 1], columns: 1, rows: 1, control } } } }] } })).toHaveProperty("Made");
  }
  await openDesk(page, ENGINE, "Show");
  const controller = await midi.plug();
  const pads = () => [1, 2, 4, 6].map((column) => controller.lit()[padAt(column, 1)]);
  const [warm, white] = ["8", "3"];
  await afterEmitted(controller.leds, "led", pads, "2 cue stacks, a group master and a free cell").toEqual([`${warm} at 50%`, `${white} at 50%`, "3 at 100%", undefined]);

  // A cell shows what its pad plays in place of it. A mapping of a pad to the cue stack of its own cell shows nothing.
  const input = (await query(ENGINE)).controller.devices[0]!.input!;
  const mapped = [["Pad 1, 1", { Stack: { stack: 2 } }], ["Pad 2, 1", { Stack: { stack: 2 } }], ["Pad 7, 3", "Blackout"]] as const;
  for (const [control, action] of mapped) await accepted({ MapControl: { input, control, shift: false, action, press: null, colour: null, ready: null, running: null } });
  const marks = widgetOf(page, "Page").locator(".s-pad");
  const second = "Cue stack 2";
  await expect(marks).toHaveText([`Pad: ${second}`, "Pad: Blackout"]);
  await expect(marks.first(), "the mark is on the cell of column 1").toHaveCSS("grid-area", "1 / 1");
  await page.screenshot({ path: "harness/out/b4/pad-marks.png" });
  // Each function has 1 colour on its pad and in its cell: PERFORM yellow, Record live red, Blackout white. Steady: it is on. It flashes while Record live waits for a song and while Blackout is on.
  const pageOf = widgetOf(page, "Page");
  const search = widgetOf(page, "Library").getByRole("searchbox");
  for (const [at, name] of ["PERFORM", "Record live", "Blackout"].entries()) {
    await search.fill(name);
    await widgetOf(page, "Library").getByRole("option", { name: new RegExp(`^${name}`) }).first().dragTo(pageOf.getByRole("option", { name: `Free cell, column ${at + 1}, row 2`, exact: true }));
    await expect(pageOf.getByRole("button", { name, exact: true })).toBeVisible();
  }
  await search.fill("");
  await accepted({ MapControl: { input, control: "Below 1", shift: false, action: "Blackout", press: null, colour: null, ready: null, running: null } });
  const ledsOf = () => [padAt(1, 2), padAt(2, 2), padAt(3, 2), padAt(7, 3), lowerKey(1)].map((led) => controller.lit()[led] ?? "off");
  /** What each LED shows in 2 s. */
  const shownBy = async () => {
    const shown = ledsOf().map(() => new Set<string>());
    for (let step = 0; step < 40; step++) { await clock.advance(50); ledsOf().forEach((now, at) => shown[at]!.add(now)); }
    return shown.map((each) => [...each].sort().join(", "));
  };
  const [white3, whiteOff] = ["3 at 100%, off", "3 at 50%"];
  await afterEmitted(controller.leds, "led", ledsOf, "the 3 functions are off").toEqual(["13 at 50%", "5 at 50%", whiteOff, whiteOff, "off"]);
  await pageOf.screenshot({ path: "harness/out/ui/t340/page-off.png" });
  for (const column of [1, 2, 3]) controller.tap(padAt(column, 2));
  await afterPicture(ENGINE, ({ state }) => state.blackout).toBe(true);
  expect(await shownBy(), "the 3 functions are on").toEqual(["13 at 100%", "5 at 100%, off", white3, white3, "blinks"]);
  for (const [name, word] of [["PERFORM", "On"], ["Record live", "Waiting"], ["Blackout", "On"]] as const) await expect(pageOf.getByRole("button", { name, exact: true })).toHaveText(`${name}${word}`);
  await expect(marks.last(), "the cell whose pad has its own mapping").toHaveText("Pad: Blackout · On");
  await page.screenshot({ path: "harness/out/ui/t340/page-on.png" });
  // A press in the window ends Blackout, and the other 2 stay on.
  await pageOf.getByRole("button", { name: "Blackout", exact: true }).click();
  await expect(marks.last()).toHaveText("Pad: Blackout");
  expect(await shownBy(), "Blackout is off").toEqual(["13 at 100%", "5 at 100%, off", whiteOff, whiteOff, "off"]);
  for (const column of [1, 2]) controller.tap(padAt(column, 2));
  await afterEmitted(controller.leds, "led", ledsOf, "all are off again").toEqual(["13 at 50%", "5 at 50%", whiteOff, whiteOff, "off"]);
  for (const [control] of mapped) await accepted({ UnmapControl: { input, control, shift: false } });
  await expect(marks).toHaveCount(0);

  await accepted({ SetGroupMaster: { group: "Movers", level: 0 } });
  await afterEmitted(controller.leds, "led", pads, "the group master at 0").toEqual([`${warm} at 50%`, `${white} at 50%`, "3 at 50%", undefined]);

  // A cue stack that runs has a bright LED, and it is steady while Record waits.
  expect(await send(ENGINE, { SetIntensity: { target: { Fixture: { fixture: MOVER } }, intensity: 65535 } })).toHaveProperty("Grabbed");
  expect(await send(ENGINE, { StartStack: { stack: 1, when: "Now", at_once: true, level: 255 } })).toHaveProperty("Started");
  controller.tap(padAt(5, 1));
  await afterEmitted(controller.leds, "led", pads, "Record waits for a cell").toEqual([`${warm} at 100%`, `${white} at 50%`, "3 at 50%", "3 pulses"]);
  controller.tap(padAt(5, 1));
  await afterEmitted(controller.leds, "led", pads, "Record ended").toEqual([`${warm} at 100%`, `${white} at 50%`, "3 at 50%", undefined]);

  // Page 1 has a cue stack that runs. While Page 2 is open, its button is always on, and the one of Page 1 only flashes.
  const from = controller.log.out.length;
  controller.tap(rightKey(2));
  await afterEmitted(controller.leds, "led", () => [...pads(), controller.lit()[rightKey(2)]], "Page 2 is empty").toEqual([undefined, undefined, undefined, undefined, "on"]);
  expect(controller.log.out[from], "the LED of the button that he pressed comes first").toBe("907101");
  let on = 0;
  for (let step = 0; step < 80; step++) {
    await clock.advance(50);
    expect(controller.lit()[rightKey(2)], "the open page").toBe("on");
    if (controller.lit()[rightKey(1)] === "on") on++;
  }
  expect(on, "the flashes of Page 1 in 4 s").toBeGreaterThan(0);
  expect(on, "Page 1 is dark most of the time").toBeLessThan(20);

  // The name of a fader is below its handle, at 0, 50 and 100 %, and it shows completely: on a small fader without "Group master of".
  expect(await send(ENGINE, { SetGroup: { name: "Movers 2", members: [{ Fixture: { fixture: MOVER } }] } })).toBe("Accepted");
  for (const fader of [1, 2, 3]) await accepted({ MapControl: { input, control: `Fader ${fader}`, shift: false, action: { Level: { GroupMaster: { group: "Movers 2" } } }, press: null, colour: null, ready: null, running: null } });
  await showLayout(page, "I/O");
  await actionOf(page, "Map controls").click();
  for (const [at, position] of [0, 64, 127].entries()) controller.move(at + 1, position);
  const faders = widgetOf(page, "Controller").getByRole("option", { name: /^Fader ([123]|9)$/ });
  for (const [at, window] of WINDOWS.entries()) {
    await page.setViewportSize(window);
    await expect.poll(() => faders.evaluateAll((cells) => cells.map((cell) => {
      const [box, name, text] = [cell.getBoundingClientRect(), cell.querySelector("b")!, cell.querySelector<HTMLElement>("b > span")!];
      const handle = parseFloat(getComputedStyle(cell, "::after").bottom);
      return { shows: /Movers 2$|^Grand\s+Master$/.test(text.innerText), below: name.getBoundingClientRect().top >= box.bottom - box.height * 0.24, whole: text.scrollHeight <= text.clientHeight + 2 && text.getBoundingClientRect().top >= name.getBoundingClientRect().top - 1, handle: handle > box.height * 0.2 };
    })), window.width + " wide").toEqual(Array(4).fill({ shows: true, below: true, whole: true, handle: true }));
    await widgetOf(page, "Controller").screenshot({ path: `harness/out/b4/io/fader-names-${at}.png` });
  }
  await expect(faders.first()).toHaveAttribute("title", "Fader 1: Group master of Movers 2");
});

test("I/O: the drawing shows the lights of the controller, a control can have no function, and the tests of the functions and of the LEDs end with Stop all", async ({ page, engine: ENGINE, network, midi, clock, frames }) => {
  const strip = await stripWith(network, ENGINE);
  const expectStrip = async (lit: Record<string, number>, why: string) => { await clock.advance(NEXT_FRAMES_MS); await afterFrames(frames.log, () => litOf(1, strip.last()?.channels ?? []), why).toEqual(lit); };
  await openDesk(page, ENGINE, "I/O");
  const controller = await midi.plug();
  await widgetOf(page, "Inputs").getByRole("option", { name: "APC mini mk2", exact: true }).click();
  await actionOf(page, "Map controls").click();
  const drawn = (name: string) => widgetOf(page, "Controller").getByRole("option", { name, exact: true });
  const colourOf = (name: string) => drawn(name).evaluate((element) => element.style.getPropertyValue("--led"));
  // By hand from the profile: the buttons at the right are green, and the ones below are red.
  await expect.poll(() => colourOf("Right 1"), "the page that shows").toBe("rgb(24 216 56)");
  await expect(drawn("Below 8")).not.toHaveAttribute("data-lit");
  controller.tap(lowerKey(8));
  await expect(drawn("Below 8"), "Blackout is on").toHaveAttribute("data-lit");
  await afterEmitted(controller.leds, "led", () => controller.lit()[lowerKey(8)]).toBeDefined();
  await expectStrip(BLACKOUT, "Blackout");
  controller.tap(lowerKey(8));
  await expect(drawn("Below 8")).not.toHaveAttribute("data-lit");

  // Functions Off: the message shows, and the light stays.
  const details = widgetOf(page, "I/O details");
  const choose = (group: string, name: string) => details.getByRole("radiogroup", { name: group, exact: true }).getByRole("radio", { name, exact: true }).click();
  await choose("Functions", "Off");
  await afterPicture(ENGINE, ({ controller: now }) => now?.devices[0]?.test.functions_off).toBe(true);
  controller.tap(lowerKey(7));
  controller.tap(lowerKey(8));
  await expect(widgetOf(page, "Inputs").getByRole("option", { name: "APC mini mk2", exact: true })).toContainText("Below 8, value 127, 0");
  await expectStrip(FULL, "Blackout with the functions off");
  await expect(page.locator(".w-rig"), "each layout says that a test runs").toHaveAttribute("title", /^APC mini mk2: test mode/);
  // The LED test: the pads are red, green, blue and white, 1 second each.
  await choose("MIDI controller LEDs", "Test");
  const colours = new Set<string>();
  for (let second = 0; second < 4; second += 1) {
    await clock.advance(1000);
    await expect.poll(async () => { const now = await colourOf("Pad 1, 1"); return now !== "" && !colours.has(now); }).toBe(true);
    colours.add(await colourOf("Pad 1, 1"));
    expect(new Set(Array.from({ length: 64 }, (_, note) => controller.lit()[note])).size, "all pads show 1 colour").toBe(1);
  }
  await page.keyboard.press("Meta+.");
  await afterPicture(ENGINE, ({ controller: now }) => now?.devices[0]?.test, "Stop all ends the tests").toEqual({ functions_off: false, leds: false });
  await expect(drawn("Pad 1, 1")).not.toHaveAttribute("data-lit");
  controller.tap(lowerKey(8));
  await expectStrip(BLACKOUT, "Blackout works again");
  controller.tap(lowerKey(8));

  // No function: the button of the profile does nothing any more.
  await giveFunction(page, "No function");
  await afterEngine(async () => (await query(ENGINE)).mappings.map(({ action }) => action)).toEqual(["Nothing"]);
  controller.tap(lowerKey(8));
  await expectStrip(FULL, "a control with no function");
  await actionOf(page, "Remove mapping").click();
  await afterEngine(async () => (await query(ENGINE)).mappings).toEqual([]);
  controller.tap(lowerKey(8));
  await expectStrip(BLACKOUT, "the function of the profile is back");
  controller.tap(lowerKey(8));

  // A pad shows the button of the page that it plays, and Messages says what it did. The Grand Master in the drawing has its value of now.
  expect(await send(ENGINE, "Record")).toHaveProperty("Started");
  await expect(drawn("Pad 1, 1")).toContainText("Cue stack 1");
  await expect(drawn("Pad 1, 1").locator(".s-picture")).toHaveCount(1);
  controller.tap(padAt(1, 1));
  await expect(details.getByRole("table", { name: "Messages", exact: true }).getByRole("row", { name: /^Pad 1, 1/ })).toContainText("Cue stack 1");
  const masterAt = () => drawn("Fader 9").evaluate((element) => element.style.getPropertyValue("--at"));
  await expect.poll(masterAt).toBe("100%");
  expect(await send(ENGINE, { SetMaster: { level: 51 } })).toBe("Accepted");
  await expect.poll(masterAt, "51 of 255").toBe("20%");
});

test("I/O: a fader that sends a pitch bend and a button that sends a program change have functions", async ({ page, engine: ENGINE, network, midi, clock, frames }) => {
  const strip = await stripWith(network, ENGINE);
  const expectStrip = async (lit: Record<string, number>, why: string) => { await clock.advance(NEXT_FRAMES_MS); await afterFrames(frames.log, () => litOf(1, strip.last()?.channels ?? []), why).toEqual(lit); };
  await openDesk(page, ENGINE, "I/O");
  // Fader 1 of the Zoom R16 is the pitch bend of channel 1. The desk proposes its profile by the name of the port.
  const zoom = await midi.connect("Zoom R16");
  await widgetOf(page, "Inputs").getByRole("button", { name: "Add R16", exact: true }).click();
  await expect(widgetOf(page, "Inputs").getByRole("option", { name: "R16", exact: true })).toContainText("MIDI controller");
  zoom.send(0xe0, 0, 127);
  await expect(widgetOf(page, "Inputs").getByRole("option", { name: "R16", exact: true })).toContainText("Fader 1");
  await giveFunction(page, "Grand Master");
  await afterEngine(async () => (await query(ENGINE)).mappings.map(({ action }) => action)).toEqual([{ Level: "GrandMaster" }]);
  await expectStrip(FULL, "before the move");
  zoom.send(0xe0, 0, 126, 0xe0, 0, 0);
  await expectStrip(BLACKOUT, "the fader is at its end");
  zoom.send(0xe0, 0, 127);
  await expectStrip(FULL, "the fader is at the top");

  const touch = await midi.connect("X-Touch Compact", 2);
  await widgetOf(page, "Inputs").getByRole("button", { name: "Add X-Touch Compact", exact: true }).click();
  await expect(widgetOf(page, "Inputs").getByRole("option", { name: "X-Touch Compact", exact: true })).toContainText("MIDI controller");
  touch.send(0xc0, 1);
  await expect(widgetOf(page, "Inputs").getByRole("option", { name: "X-Touch Compact", exact: true })).toContainText("Layer B");
  await giveFunction(page, "Blackout");
  await afterEngine(async () => (await query(ENGINE)).mappings.length).toBe(2);
  touch.send(0xc0, 1);
  await expectStrip(BLACKOUT, "the program change");
});

test("I/O: a palette, an FX and Stop all go from the Library to controls of the controller, and each one does it at the DMX output", async ({ page, engine: ENGINE, network, midi, clock, frames }) => {
  const strip = await network.plug("Strip");
  expect(await send(ENGINE, { AddOutput: { kind: { Ddp: { address: strip.address, color: "Rgbw" } }, universes: [1] } })).toBe("Accepted");
  expect(await send(ENGINE, { SetColourPalette: { name: "Deep red", red: 65535, green: 0, blue: 0 } })).toBe("Accepted");
  expect(await send(ENGINE, { SetGroup: { name: "Movers", members: [{ Fixture: { fixture: MOVER } }] } })).toBe("Accepted");
  const lit = () => litOf(1, strip.last()?.channels ?? []);
  await openDesk(page, ENGINE, "I/O");
  const controller = await midi.plug();
  const inputs = widgetOf(page, "Inputs");
  await inputs.getByRole("option", { name: "APC mini mk2", exact: true }).click();
  // He makes I/O details as wide as it goes. The Universes then collapse, and Map controls has room for the Controller.
  await drag(page, await middleOf(page.locator('.f-border[data-axis="columns"]').last()), await middleOf(inputs));
  await actionOf(page, "Map controls").click();
  const library = widgetOf(page, "Library");
  const target = (name: string) => widgetOf(page, "Controller").getByRole("option", { name, exact: true });
  const dropOn = async (thing: string, name: string) => {
    await library.getByRole("searchbox").fill(thing);
    await drag(page, await middleOf(library.getByRole("option", { name: thing, exact: true }).first()), await middleOf(target(name)));
    await expect(target(name)).not.toHaveText("");
  };
  await dropOn("Deep red", "Pad 1, 1");
  await dropOn("Circle", "Pad 2, 1");
  await dropOn("Stop all", "Pad 3, 1");
  await afterEngine(async () => (await query(ENGINE)).mappings.map(({ control, action }) => ({ control, action }))).toEqual([
    { control: "Pad 1, 1", action: { Stack: { stack: 1 } } }, { control: "Pad 2, 1", action: { Stack: { stack: 2 } } }, { control: "Pad 3, 1", action: { Do: "StopAll" } },
  ]);
  const press = async (column: number) => { controller.tap(padAt(column, 1)); await expect(inputs.getByRole("option", { name: "APC mini mk2", exact: true })).toContainText(`Pad ${column}, 1, value 127, 0`); await clock.advance(NEXT_FRAMES_MS); };
  const rest = lit();
  await press(1);
  await afterFrames(frames.log, lit, "the palette gives light").not.toEqual(rest);
  const red = lit();
  await press(2);
  // The first part of the circle is below the end of the travel of the Mover.
  await clock.advance(1500);
  await afterFrames(frames.log, lit, "the FX moves the light").not.toEqual(red);
  await press(3);
  await afterFrames(frames.log, lit, "Stop all").toEqual(rest);
  // The dock shows fixtures with no output before this warning, so each universe of the show gets one.
  expect(await send(ENGINE, { AddOutput: { kind: { Ddp: { address: (await network.plug("Wall")).address, color: "Rgbw" } }, universes: [2, 3, 4, 5] } })).toBe("Accepted");
  // VirtualDJ connects while the controller is in use. The dock warns, also beside another error, until he says in I/O that VirtualDJ ignores this controller.
  expect((await fetch(`http://${ENGINE}/test/os2l?time=0`, { method: "POST", body: '{"evt":"subscribed","trigger":"crossfader","value":0.5}\n' })).ok).toBe(true);
  await clock.advance(1500);
  const warning = page.getByTitle("APC mini mk2: also used by VirtualDJ");
  await expect(warning.locator(".k-status")).toHaveAttribute("data-colour", "warn");
  await widgetOf(page, "Blackout").getByRole("button").click();
  await expect(page.getByTitle("Blackout: on")).toBeVisible();
  await expect(warning).toBeVisible();
  await showLayout(page, "Show");
  await warning.click();
  await expect(widgetOf(page, "Inputs").getByRole("option", { name: "APC mini mk2", exact: true })).toHaveAttribute("aria-selected", "true");
  const ignore = widgetOf(page, "I/O details").getByRole("button", { name: "I set Ignore", exact: true });
  await ignore.click();
  await expect(warning).toHaveCount(0);
  await ignore.click();
  await expect(warning).toBeVisible();
});

test("Tempo: it comes from the audio input, from VirtualDJ as soon as it connects, and from Tap until he presses Automatic", async ({ page, engine: ENGINE, network, clock }) => {
  const post = async (path: string, body: string | Float32Array<ArrayBuffer>) => expect((await fetch(`http://${ENGINE}/test/${path}`, { method: "POST", body })).ok, path).toBe(true);
  await stripWith(network, ENGINE);
  await openDesk(page, ENGINE, "I/O");
  const dock = page.getByRole("button", { name: "Tap", exact: true });
  const open = page.getByRole("button", { name: "Tempo source", exact: true });
  await open.click();
  const tempo = widgetOf(page, "Tempo");
  const automatic = tempo.getByRole("button", { name: "Automatic", exact: true });
  await expect(tempo).toContainText("VirtualDJ not connected");
  await expect(automatic).toHaveAttribute("aria-disabled", "true");

  await post("inputs", JSON.stringify(["Mixer"]));
  await tempo.getByRole("combobox", { name: "Device" }).click();
  await page.getByRole("option", { name: "Mixer", exact: true }).click();
  await expect(dock).toContainText("Audio");
  const now = await clock.now();
  await post("beats", JSON.stringify([1, 2, 3].map((beat) => ({ source: "Audio", time: now + (beat * 60_000) / 126.4, bpm: 126.4 }))));
  await clock.advance(1500);
  await expect(tempo).toContainText("Audio, 126.4 BPM");
  const input = page.getByRole("option", { name: "Audio input", exact: true });
  // Another song can play: the newest measurement has another tempo. A short tone is the signal.
  await post(`samples?input=1&time=${await clock.now()}`, Float32Array.from({ length: 3000 }, (_, at) => Math.sin(at / 5) / 2));
  for (const [sure, says] of [[false, "126.4 BPM, not confirmed"], [true, "126.4 BPM"]] as const) {
    await post("beats", JSON.stringify([{ source: "Audio", time: await clock.now(), bpm: 126.4, sure }]));
    await clock.advance(NEXT_FRAMES_MS);
    await expect(tempo.getByRole("definition").last()).toHaveText(says);
    await expect(input).toContainText(`Tempo source, ${says}`);
  }

  // A press outside Tempo closes it. 1 tap does not end Automatic, and the marks count it. The 4th one in a regular tempo sets the tempo.
  const marks = page.locator(".w-tap .w-beats i");
  await dock.click();
  await clock.advance(NEXT_FRAMES_MS);
  await expect(page.locator(".w-tap .w-beats i[data-tap][data-on]")).toHaveCount(1);
  await expect(dock).toContainText("Audio");
  for (const wait of [476 - NEXT_FRAMES_MS, 476, 476]) {
    await clock.advance(wait);
    await dock.click();
  }
  await clock.advance(NEXT_FRAMES_MS);
  await expect(page.locator(".w-tap .w-beats i[data-tap]")).toHaveCount(0);
  await open.click();
  await expect(tempo).toContainText("Your taps");
  // The desk takes a press at the next frame, so the tempo of the taps is near 126.
  await expect(tempo).toContainText(/Tap, 12\d BPM/);
  const range = tempo.getByRole("radio", { name: "100 to 200", exact: true });
  await expect(range).toHaveAttribute("aria-disabled", "true");
  await automatic.click();
  await expect(dock).toContainText("Audio");

  // The analysis gives half of the tempo of a song with 174 BPM.
  const songAt174 = async () => {
    const from = await clock.now();
    await post("beats", JSON.stringify([1, 2, 3].map((beat) => ({ source: "Audio", time: from + (beat * 60_000) / 87, bpm: 87 }))));
    await clock.advance(2100);
  };
  await songAt174();
  await expect(tempo).toContainText("Audio, 87.0 BPM");
  await range.click();
  await expect(range).toHaveAttribute("aria-checked", "true");
  await songAt174();
  await expect(tempo).toContainText("Audio, 174.0 BPM");

  // The press comes on a beat whose mark is not the first one.
  await clock.advance(345);
  await expect(marks.first()).not.toHaveAttribute("data-on");
  await tempo.getByRole("button", { name: "Beat 1" }).click();
  await clock.advance(NEXT_FRAMES_MS);
  await expect(marks.first()).toHaveAttribute("data-on");

  await post(`os2l?time=${await clock.now()}`, "\n");
  await clock.advance(NEXT_FRAMES_MS);
  await expect(dock).toContainText("VirtualDJ");
  await clock.advance(2100);
  await expect(tempo).toContainText("VirtualDJ no beat");
  await expect(tempo).toContainText("174.0 BPM, held");
});
