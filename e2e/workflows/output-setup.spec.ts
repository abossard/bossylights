import { expect, test } from "../engine";
import type { Locator } from "@playwright/test";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createSocket } from "node:dgram";
import { EventEmitter } from "node:events";
import { copyFileSync, readFileSync } from "node:fs";
import { framePeriod, query, send, sent } from "../api";
import type { Reply, Request } from "../../ui/src/engine-api.ts";
import { expectNoDroppedFrames } from "../checks";
import { latePictures } from "../commands";
import { record, toggle } from "../cue-stacks";
import type { DdpDevice } from "../ddp";
import { plugWidget, type Widget } from "../widget";
import { barOf, expectUnderFinger, isAt, pressOn, pressUndo, programmerOf, showFader, undoOf, useLayout } from "../layout";
import { afterEmitted, afterEngine, afterFile, afterFrames, afterRequests } from "../settled";

const DIMMER = { maker: "Proel", model: "Analogue Dimmer 6Ch", mode: "1Ch Group Mode" };
const AT = 400;

/** KEEP-AWAKE: each caffeinate that the process `engine` runs, and whether it holds the assertion that stops the sleep of an idle Mac. The Mac has assertions of other programs too. */
function caffeinatesOf(engine: number): Array<{ pid: number; asserts: boolean }> {
  // pgrep exits 1 when it finds none.
  const found = spawnSync("pgrep", ["-P", String(engine), "caffeinate"], { encoding: "utf8" }).stdout.split("\n").filter(Boolean);
  const assertions = execFileSync("pmset", ["-g", "assertions"], { encoding: "utf8" });
  return found.map((pid) => ({ pid: Number(pid), asserts: new RegExp(`pid ${pid}\\(caffeinate\\): .*PreventUserIdleSystemSleep`).test(assertions) }));
}

/**
 * KEEP-AWAKE: the log of the power assertions of the Mac (`pmset -g assertionslog`). `changed` emits "change" when an assertion came or went, so the test waits for that event.
 * pmset writes each change at once only to a terminal, so `script` gives it one. The function ends when the log is ready.
 */
async function assertionLog() {
  const log = spawn("script", ["-q", "/dev/null", "pmset", "-g", "assertionslog"], { stdio: ["ignore", "pipe", "inherit"] });
  const changed = new EventEmitter();
  let text = "";
  log.stdout.on("data", (bytes) => {
    text += bytes;
    changed.emit("change");
  });
  await afterEmitted(changed, "change", () => text).toContain("Showing assertion changes");
  return { changed, end: () => void log.kill() };
}

// W1a (Q51): the operator adds a DDP output in the UI on universe 1. Its debug mode (Q50) shows each channel at rest.
// In the garage rig (Q58), only the Mover sends a value at rest: 5 at 1/21.
// OUT-USB-PRO (Q36): then the engine finds two DMX USB Pro adapters, and output setup lists each one.
// The operator selects the second one and adds it on universe 1. Its debug mode shows the same values, and only that adapter gets them.
// OUT-DDP-FIND (Q36): then two DDP devices come on the network. Output setup lists each one with its IP address (A 5).
// The operator selects the second one, which fills its IP address, and adds it on universe 1. Its debug mode shows the same values, and only that device gets them.
// OUT-UNIVERSES (Q36): then the operator patches a dimmer at 2/400 at full. The other device on universes 1 and 2 sends both, and a third device on universe 2 sends universe 2 only.
// DDP-COLOUR (owner, 2026-12-22): then the operator picks RGB for a fourth device on universe 6: it gets RGB pixels, and pixel 2 in red gives 255, 0, 0 at channels 4 to 6.
// An RGB output sends 510 of the 512 channels. A fixture needs no output (ROUND-4), so the desk takes a fixture on 6/511, and an RGB output on universe 7 with a fixture on 7/512. An output also goes while a fixture uses its universes.
// OUTPUT-REMOVE (owner, 2026-12-22): the line of each output names its universes. Then the operator records the Mover and the dimmer as Cue stack 1, and removes the third device and the DMX USB Pro, each with 2 presses.
// The last frame of a removed output is the rig at rest with Blackout, and its device gets no more frames. The other device keeps its DMX values, also after the desk opens the saved show again.
// UNDO (owner, 2026-12-11): Undo gives a removed output back with the values that it had, and takes a new output back as Remove output does.
// KEEP-AWAKE (on macOS): while the show has an output, the engine runs one caffeinate, which keeps an idle Mac awake. It has none with no output. It stays with a second output and with the window closed, and it goes when each output is removed.
test("add a DDP output, then a DMX USB Pro and a DDP device that the desk finds, on universe 1, then DDP devices on universes 1 and 2 and on universe 2: the output list shows each, and its debug mode sends each universe; Remove output ends one output dark with 2 presses, and the others keep their DMX values", { tag: ["@OUT-DDP", "@OUT-USB-PRO", "@OUT-DDP-FIND", "@OUT-UNIVERSES", "@QUEUE-DELTA", "@PATCH-RIG", "@DDP-COLOUR", "@DESK-STATUS", "@OUTPUT-REMOVE", "@UNDO", "@SMALL-REST", "@KEEP-AWAKE"] }, async ({ page, engine: ENGINE, own, adapters, network, clock, frames, recording, check, show, reopen }, testInfo) => {
  const udp = createSocket("udp4");
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const to = `127.0.0.1:${udp.address().port}`;
  let output: number | undefined;
  let usb: number | undefined;
  let found: number | undefined;
  let spread: number | undefined;
  let second: number | undefined;
  let fixture: number | undefined;
  const widgets: Widget[] = [];
  const assertions = process.platform === "darwin" ? await assertionLog() : undefined;
  /** KEEP-AWAKE: checks each caffeinate of the first engine, after the event "an assertion of the Mac came or went". */
  const expectAwake = async (caffeinates: unknown[], where: string) => {
    if (assertions) await afterEmitted(assertions.changed, "change", () => caffeinatesOf(own.pid()), where).toEqual(caffeinates);
  };
  try {
    await page.goto(`/?engine=ws://${ENGINE}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    await expectAwake([], "with no output the engine runs no caffeinate");

    await useLayout(page, "Outputs");
    // The Patch also has a Universe field (W1b): find the fields next to "Add output".
    const addOutput = page.getByRole("button", { name: "Add output" }).locator("..");
    const refusal = page.getByRole("region", { name: "Outputs", exact: true }).getByRole("alert");
    await addOutput.getByRole("radio", { name: "DDP" }).click();
    await addOutput.getByLabel("IP address", { exact: true }).fill(to);
    await addOutput.getByLabel("First universe", { exact: true }).fill("1");
    await addOutput.getByRole("button", { name: "Add output" }).click();

    const line = page.getByTestId("outputs").getByRole("listitem").filter({ hasText: `DDP to ${to}` });
    await expect(line).toHaveCount(1);
    await clock.advance(await framePeriod(ENGINE));
    await expectAwake([{ pid: expect.any(Number), asserts: true }], "with an output the engine keeps the Mac awake");
    const awake = assertions ? caffeinatesOf(own.pid()) : [];

    await line.getByRole("button", { name: "Debug" }).click();
    const debug = line.locator('[data-testid^="debug-"]');
    await expect(debug).toHaveCount(1);
    output = Number((await debug.getAttribute("data-testid"))?.slice("debug-".length));
    expect(Number.isInteger(output) && output >= 1).toBe(true);

    // The debug mode of the output: the bytes that it sends start at address 1 of universe 1. Each one is 0, but 5 at 1/21.
    // Poll: another test file can hold a channel of universe 1 for a short time.
    await afterEngine(async () => {
        const { universes: [[first]], bytes } = await sent(ENGINE, output!);
        return { first, full: bytes.length >= 512, at21: bytes[20], lit: bytes.filter((value) => value !== 0).length };
      })
      .toEqual({ first: 1, full: true, at21: 5, lit: 1 });
    await expect(debug.locator("[data-channel]")).toHaveCount(1);
    await expect(debug.locator('[data-channel="1/21"]')).toHaveAttribute("data-value", "5");

    // Output setup lists each DMX USB Pro that the engine finds, in the order of their USB serial numbers. No adapter: none.
    const usbPros = addOutput.getByRole("radio", { name: /^DMX USB Pro/ });
    await expect(usbPros).toHaveCount(0);
    const [plain, selected] = [await plugWidget(adapters, "EN000001"), await plugWidget(adapters, "EN000002")];
    widgets.push(plain, selected);
    await expect(usbPros).toHaveCount(2);
    await expect(addOutput.getByRole("radio", { name: "DMX USB Pro", exact: true })).toHaveCount(1);
    await expect(addOutput.getByRole("radio", { name: "DMX USB Pro 2", exact: true })).toHaveCount(1);

    // Select the second adapter and add it on universe 1. A DMX USB Pro has no IP address.
    await addOutput.getByRole("radio", { name: "DMX USB Pro 2", exact: true }).click();
    await addOutput.getByLabel("First universe", { exact: true }).fill("1");
    await addOutput.getByRole("button", { name: "Add output" }).click();

    const usbLine = page.getByTestId("outputs").getByRole("listitem").filter({ hasText: "DMX USB Pro 2" });
    await expect(usbLine).toHaveCount(1);
    await clock.advance(2 * (await framePeriod(ENGINE)));
    await expect(usbLine).toContainText("DMX USB Pro 2, running, 44 a second");
    await expect(line).toHaveCount(1);
    await expectAwake(awake, "a second output starts no other caffeinate");

    await usbLine.getByRole("button", { name: "Debug" }).click();
    const usbDebug = usbLine.locator('[data-testid^="debug-"]');
    await expect(usbDebug).toHaveCount(1);
    const added = Number((await usbDebug.getAttribute("data-testid"))?.slice("debug-".length));
    expect(Number.isInteger(added) && added >= 1 && added !== output).toBe(true);
    usb = added;

    // The engine has the output that the operator added: the second adapter, on universe 1.
    expect((await query(ENGINE)).project.outputs[added - 1]).toEqual({ Kind: { kind: { DmxUsbPro: { adapter: 2 } }, universes: [1] } });

    // The debug mode of the DMX USB Pro: the same 512 channels of universe 1, each 0, but 5 at 1/21.
    await afterEngine(async () => {
        const { universes: [[first]], bytes } = await sent(ENGINE, added);
        return { first, full: bytes.length >= 512, at21: bytes[20], lit: bytes.filter((value) => value !== 0).length };
      })
      .toEqual({ first: 1, full: true, at21: 5, lit: 1 });
    await expect(usbDebug.locator("[data-channel]")).toHaveCount(1);
    await expect(usbDebug.locator('[data-channel="1/21"]')).toHaveAttribute("data-value", "5");

    // The selected adapter gets these values as "send DMX" messages (label 6): the start code 0, then 512 channels.
    // The other adapter gets no DMX.
    await afterFrames(frames.log, () => {
        const data = selected.last(6) ?? [];
        return { size: data.length, start: data[0], at21: data[21], lit: data.filter((value) => value !== 0).length };
      })
      .toEqual({ size: 513, start: 0, at21: 5, lit: 1 });
    expect(plain.count(6)).toBe(0);

    // Output setup lists each DDP device that answers the discovery query of the desk, with its IP address. No device: none.
    // The desk asks the network again after some seconds, so a new device can need some seconds to come into the list.
    const ddpDevices = addOutput.getByRole("radio", { name: /^DDP / });
    await expect(ddpDevices).toHaveCount(0);
    const [other, chosen] = [await network.plug("Strip"), await network.plug("Panel")];
    await expect(ddpDevices).toHaveCount(2);
    await expect(addOutput.getByRole("radio", { name: `DDP ${other.address}`, exact: true })).toHaveCount(1);
    await expect(addOutput.getByRole("radio", { name: `DDP ${chosen.address}`, exact: true })).toHaveCount(1);

    // Select the second device. Its IP address fills the field, in place of the address that the operator typed before.
    await addOutput.getByRole("radio", { name: `DDP ${chosen.address}`, exact: true }).click();
    await expect(addOutput.getByLabel("IP address", { exact: true })).toHaveValue(chosen.address);
    await addOutput.getByLabel("First universe", { exact: true }).fill("1");
    await addOutput.getByRole("button", { name: "Add output" }).click();

    const foundLine = page.getByTestId("outputs").getByRole("listitem").filter({ hasText: `DDP to ${chosen.address}` });
    await expect(foundLine).toHaveCount(1);
    await clock.advance(await framePeriod(ENGINE));
    await expect(line).toHaveCount(1);
    await expect(usbLine).toHaveCount(1);

    await foundLine.getByRole("button", { name: "Debug" }).click();
    const foundDebug = foundLine.locator('[data-testid^="debug-"]');
    await expect(foundDebug).toHaveCount(1);
    const ddp = Number((await foundDebug.getAttribute("data-testid"))?.slice("debug-".length));
    expect(Number.isInteger(ddp) && ddp >= 1 && ddp !== output && ddp !== added).toBe(true);
    found = ddp;

    // The engine has the output that the operator added: DDP to the selected device, as RGBW pixels (A 2), on universe 1.
    expect((await query(ENGINE)).project.outputs[ddp - 1]).toEqual({ Kind: { kind: { Ddp: { address: chosen.address, color: "Rgbw" } }, universes: [1] } });

    // The debug mode of the DDP device: the same 512 channels of universe 1, each 0, but 5 at 1/21.
    await afterEngine(async () => {
        const { universes: [[first]], bytes } = await sent(ENGINE, ddp);
        return { first, full: bytes.length >= 512, at21: bytes[20], lit: bytes.filter((value) => value !== 0).length };
      })
      .toEqual({ first: 1, full: true, at21: 5, lit: 1 });
    await expect(foundDebug.locator("[data-channel]")).toHaveCount(1);
    await expect(foundDebug.locator('[data-channel="1/21"]')).toHaveAttribute("data-value", "5");

    // The selected device gets these values as DDP frames of RGBW pixels (data type 0x1B): 512 channels from offset 0.
    // The other device gets no frame.
    await afterFrames(frames.log, () => {
        const frame = chosen.last();
        return { type: frame?.type, size: frame?.channels.length, at21: frame?.channels[20], lit: frame?.channels.filter((value) => value !== 0).length };
      })
      .toEqual({ type: 0x1b, size: 512, at21: 5, lit: 1 });
    expect(other.frames()).toBe(0);

    // OUT-UNIVERSES (Q36, A 6): the operator assigns a first universe and a number of universes to an output.
    // The Mover rests at 5 at 1/21. The LED Matrix line 1 of the garage rig is at 2/1 to 2/320, so a dimmer goes to the free address 2/400.
    await useLayout(page, "Patch");
    const patch = page.getByRole("region", { name: "Patch" });
    await patch.getByLabel("Fixture type", { exact: true }).fill("Analogue Dimmer");
    await patch.getByRole("option", { name: `${DIMMER.maker} ${DIMMER.model}` }).click();
    await patch.getByRole("radio", { name: DIMMER.mode }).click();
    await patch.getByLabel("Universe", { exact: true }).fill("2");
    await patch.getByLabel("Address", { exact: true }).fill(String(AT));
    await patch.getByRole("button", { name: "Add fixture" }).click();
    await expect(patch.getByRole("listitem").filter({ hasText: DIMMER.model })).toHaveCount(1);
    const patched = (await query(ENGINE)).patch.filter((p) => p.maker === DIMMER.maker && p.model === DIMMER.model);
    expect(patched.map(({ mode, universe, address }) => ({ mode, universe, address }))).toEqual([{ mode: DIMMER.mode, universe: 2, address: AT }]);
    fixture = patched[0].fixture;

    await useLayout(page, "Programmer");
    const programmer = programmerOf(page);
    await programmer.getByRole("button", { name: patched[0].name, exact: true }).click();
    await showFader(programmer.page(), "Intensity");
    const intensity = programmer.getByRole("slider", { name: "Intensity" });
    await intensity.focus();
    await intensity.press("End");
    await expect(intensity).toHaveAttribute("aria-valuenow", "100");

    await useLayout(page, "Outputs");
    // Select the other device, and add it with first universe 1 and 2 universes.
    await addOutput.getByRole("radio", { name: `DDP ${other.address}`, exact: true }).click();
    await expect(addOutput.getByLabel("IP address", { exact: true })).toHaveValue(other.address);
    await addOutput.getByLabel("First universe", { exact: true }).fill("1");
    await addOutput.getByLabel("Number of universes", { exact: true }).fill("2");
    await addOutput.getByRole("button", { name: "Add output" }).click();

    const spreadLine = page.getByTestId("outputs").getByRole("listitem").filter({ hasText: `DDP to ${other.address}` });
    await expect(spreadLine).toHaveCount(1);
    await clock.advance(await framePeriod(ENGINE));
    await spreadLine.getByRole("button", { name: "Debug" }).click();
    const spreadDebug = spreadLine.locator('[data-testid^="debug-"]');
    await expect(spreadDebug).toHaveCount(1);
    const two = Number((await spreadDebug.getAttribute("data-testid"))?.slice("debug-".length));
    expect(Number.isInteger(two) && ![output, added, ddp].includes(two)).toBe(true);
    spread = two;
    expect((await query(ENGINE)).project.outputs[two - 1]).toEqual({ Kind: { kind: { Ddp: { address: other.address, color: "Rgbw" } }, universes: [1, 2] } });

    // The debug mode of this output: 1024 channels, universe 1 then universe 2. Each one is 0, but 5 at 1/21 and 255 at 2/400.
    await afterEngine(async () => {
        const { universes: [[first]], bytes } = await sent(ENGINE, two);
        return { first, size: bytes.length, at21: bytes[20], at400: bytes[512 + AT - 1], lit: bytes.filter((value) => value !== 0).length };
      })
      .toEqual({ first: 1, size: 1024, at21: 5, at400: 255, lit: 2 });
    await expect(spreadDebug.locator("[data-channel]")).toHaveCount(2);
    await expect(spreadDebug.locator('[data-channel="1/21"]')).toHaveAttribute("data-value", "5");
    await expect(spreadDebug.locator(`[data-channel="2/${AT}"]`)).toHaveAttribute("data-value", "255");

    // The device gets the 2 universes in one frame of RGBW pixels: 1024 channels from offset 0.
    await afterFrames(frames.log, () => {
        const frame = other.last();
        return { type: frame?.type, size: frame?.channels.length, at21: frame?.channels[20], at400: frame?.channels[512 + AT - 1], lit: frame?.channels.filter((value) => value !== 0).length };
      })
      .toEqual({ type: 0x1b, size: 1024, at21: 5, at400: 255, lit: 2 });

    // A third device comes on the network. Add it with first universe 2 and 1 universe: it sends universe 2 only.
    const third = await network.plug("Bar");
    await expect(ddpDevices).toHaveCount(3);
    await addOutput.getByRole("radio", { name: `DDP ${third.address}`, exact: true }).click();
    await expect(addOutput.getByLabel("IP address", { exact: true })).toHaveValue(third.address);
    await addOutput.getByLabel("First universe", { exact: true }).fill("2");
    await addOutput.getByLabel("Number of universes", { exact: true }).fill("1");
    await addOutput.getByRole("button", { name: "Add output" }).click();

    const secondLine = page.getByTestId("outputs").getByRole("listitem").filter({ hasText: `DDP to ${third.address}` });
    await expect(secondLine).toHaveCount(1);
    await clock.advance(await framePeriod(ENGINE));
    await expect(spreadLine).toHaveCount(1);
    await secondLine.getByRole("button", { name: "Debug" }).click();
    const secondDebug = secondLine.locator('[data-testid^="debug-"]');
    await expect(secondDebug).toHaveCount(1);
    const one = Number((await secondDebug.getAttribute("data-testid"))?.slice("debug-".length));
    expect(Number.isInteger(one) && ![output, added, ddp, two].includes(one)).toBe(true);
    second = one;
    expect((await query(ENGINE)).project.outputs[one - 1]).toEqual({ Kind: { kind: { Ddp: { address: third.address, color: "Rgbw" } }, universes: [2] } });

    // The debug mode of this output: the 512 channels of universe 2, from 2/1. Each one is 0, but 255 at 2/400. The Mover of universe 1 is not there.
    await afterEngine(async () => {
        const { universes: [[first]], bytes } = await sent(ENGINE, one);
        return { first, size: bytes.length, at400: bytes[AT - 1], lit: bytes.filter((value) => value !== 0).length };
      })
      .toEqual({ first: 2, size: 512, at400: 255, lit: 1 });
    await expect(secondDebug.locator("[data-channel]")).toHaveCount(1);
    await expect(secondDebug.locator(`[data-channel="2/${AT}"]`)).toHaveAttribute("data-value", "255");

    // The third device gets universe 2 as 512 channels from offset 0.
    await afterFrames(frames.log, () => {
        const frame = third.last();
        return { type: frame?.type, size: frame?.channels.length, at400: frame?.channels[AT - 1], lit: frame?.channels.filter((value) => value !== 0).length };
      })
      .toEqual({ type: 0x1b, size: 512, at400: 255, lit: 1 });

    // DDP-COLOUR: a fourth device comes on the network. Add output has RGBW picked for DDP. Pick RGB and add it with first universe 6 and 1 universe.
    const fourth = await network.plug("Pixels");
    await addOutput.getByRole("radio", { name: `DDP ${fourth.address}`, exact: true }).click();
    const pixels = addOutput.getByRole("radiogroup", { name: "Pixels", exact: true });
    await expect(pixels.getByRole("radio", { name: "RGBW", exact: true })).toHaveAttribute("aria-checked", "true");
    await pixels.getByRole("radio", { name: "RGB", exact: true }).click();
    await addOutput.getByLabel("First universe", { exact: true }).fill("6");
    await addOutput.getByRole("button", { name: "Add output" }).click();
    await expect(page.getByTestId("outputs").getByRole("listitem").filter({ hasText: `DDP to ${fourth.address}` })).toHaveCount(1);
    await clock.advance(await framePeriod(ENGINE));
    const outputsOf = async () => (await query(ENGINE)).project.outputs;
    expect(await outputsOf()).toContainEqual({ Kind: { kind: { Ddp: { address: fourth.address, color: "Rgb" } }, universes: [6] } });
    /** The type and the size of the last frame of `device`, and each channel of it that is not 0. */
    const frameOf = (device: DdpDevice) => {
      const frame = device.last();
      return { type: frame?.type, size: frame?.channels.length, lit: Object.fromEntries((frame?.channels ?? []).flatMap((value, at): [number, number][] => (value > 0 ? [[at + 1, value]] : []))) };
    };
    await afterFrames(frames.log, () => frameOf(fourth)).toEqual({ type: 0x0b, size: 510, lit: {} });

    // Add one RGB pixel at 6/4: it is pixel 2 of the output. In red it gives 255, 0, 0 at channels 4 to 6, and no other channel of the device is lit.
    await useLayout(page, "Patch");
    const universe = patch.getByLabel("Universe", { exact: true });
    const address = patch.getByLabel("Address", { exact: true });
    const name = patch.getByLabel("Name", { exact: true });
    await name.fill("Pixel");
    await universe.fill("6");
    await address.fill("4");
    await patch.getByLabel("Columns", { exact: true }).fill("1");
    await patch.getByLabel("Rows", { exact: true }).fill("1");
    await patch.getByRole("button", { name: "Add pixel panel", exact: true }).click();
    await expect(patch.getByRole("listitem").filter({ hasText: "Pixel, Generic Pixel panel, 1 columns, 1 rows, 6/4" })).toHaveCount(1);
    await useLayout(page, "Programmer");
    const pixel = programmer.getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: "Pixel", exact: true });
    await pixel.click();
    await expect(pixel).toHaveAttribute("aria-pressed", "true");
    await showFader(programmer.page(), "Red");
    const red = programmer.getByRole("slider", { name: "Red", exact: true });
    await red.press("End");
    await expect(red).toHaveAttribute("aria-valuenow", "100");
    const inRed = { type: 0x0b, size: 510, lit: { 4: 255 } };
    await afterFrames(frames.log, () => frameOf(fourth)).toEqual(inRed);

    // Add the dimmer at 6/511, a channel that the RGB output does not send. A fixture needs no output, so the desk takes it, and the frame does not change. Undo takes it back.
    await useLayout(page, "Patch");
    const rig = (await query(ENGINE)).patch;
    const edgeAt = (place: string) => patch.getByRole("listitem").filter({ hasText: `Edge, ${DIMMER.maker} ${DIMMER.model}, ${DIMMER.mode}, ${place}` });
    await name.fill("Edge");
    await universe.fill("6");
    await address.fill("511");
    await patch.getByRole("button", { name: "Add fixture" }).click();
    await expect(edgeAt("6/511")).toHaveCount(1);
    await expect(patch.getByRole("alert")).toHaveCount(0);
    await clock.advance(await framePeriod(ENGINE));
    expect(frameOf(fourth)).toEqual(inRed);
    await pressUndo(page);
    await expect(edgeAt("6/511")).toHaveCount(0);
    await afterEngine(async () => (await query(ENGINE)).patch).toEqual(rig);

    // Add it at 7/512. No output sends universe 7. Then an RGB output on universe 7 opens, also when it does not send that channel: the device gets 510 channels.
    await name.fill("Edge");
    await universe.fill("7");
    await address.fill("512");
    await patch.getByRole("button", { name: "Add fixture" }).click();
    await expect(edgeAt("7/512")).toHaveCount(1);
    await expect(patch.getByRole("alert")).toHaveCount(0);
    await useLayout(page, "Outputs");
    const fifth = await network.plug("Edge");
    await addOutput.getByRole("radio", { name: `DDP ${fifth.address}`, exact: true }).click();
    await addOutput.getByLabel("First universe", { exact: true }).fill("7");
    await pixels.getByRole("radio", { name: "RGB", exact: true }).click();
    await addOutput.getByRole("button", { name: "Add output" }).click();
    await expect(page.getByTestId("outputs").getByRole("listitem").filter({ hasText: `DDP to ${fifth.address}` })).toHaveCount(1);
    await expect(refusal).toHaveCount(0);
    await clock.advance(await framePeriod(ENGINE));
    expect(await outputsOf()).toContainEqual({ Kind: { kind: { Ddp: { address: fifth.address, color: "Rgb" } }, universes: [7] } });
    await afterFrames(frames.log, () => frameOf(fifth)).toEqual({ type: 0x0b, size: 510, lit: {} });

    // OUTPUT-REMOVE: the line of each output names its universes after its state.
    for (const [of, words] of [
      [usbLine, "DMX USB Pro 2, running, 44 a second, universe 1"],
      [spreadLine, `DDP to ${other.address}, running, 60 a second, universes 1 to 2`],
      [secondLine, `DDP to ${third.address}, running, 60 a second, universe 2`],
    ] as const) await afterEngine(async () => (await of.innerText()).split("\n")[0], "the line of an output names its universes").toBe(words);

    // The operator records the Mover at full with the dimmer as Cue stack 1. The other device gets both, the DMX USB Pro gets the Mover, and the third device gets the dimmer.
    /** The size of the last message that the DMX USB Pro got, and each channel of it that is not 0. Byte 0 is the start code. */
    const usbFrame = () => {
      const data = selected.last(6) ?? [];
      return { size: data.length, lit: Object.fromEntries(data.flatMap((value, at): [number, number][] => (value > 0 ? [[at, value]] : []))) };
    };
    const REST = { 21: 5 };
    const MOVER = { 6: 255, 14: 255, ...REST };
    expect(frameOf(other)).toEqual({ type: 0x1b, size: 1024, lit: { ...REST, [512 + AT]: 255 } });
    await record(page, show, "Mover", 100, 1);
    await clock.advance(await framePeriod(ENGINE));
    const both = { type: 0x1b, size: 1024, lit: { ...MOVER, [512 + AT]: 255 } };
    await afterFrames(frames.log, () => frameOf(other)).toEqual(both);
    await afterFrames(frames.log, usbFrame).toEqual({ size: 513, lit: MOVER });
    expect(frameOf(third)).toEqual({ type: 0x1b, size: 512, lit: { [AT]: 255 } });

    /** The button of a line that removes its output, before the first press and after it. */
    const removeOf = (of: Locator) => of.getByRole("button", { name: "Remove output", exact: true });
    const againOf = (of: Locator, name: string) => of.getByRole("button", { name: `Press again to remove ${name}`, exact: true });

    // One press only asks. The third device gets its frames, and the show keeps the output. A press on another line asks there, and a press on another place asks no more.
    await useLayout(page, "Outputs");
    const kept = await outputsOf();
    await removeOf(secondLine).click();
    await expect(againOf(secondLine, `DDP to ${third.address}`)).toHaveCount(1);
    const got = third.frames();
    await clock.advance(await framePeriod(ENGINE));
    await afterFrames(frames.log, third.frames, "the third device gets frames after one press").toBeGreaterThan(got);
    await removeOf(spreadLine).click();
    await expect(againOf(spreadLine, `DDP to ${other.address}`)).toHaveCount(1);
    await expect(removeOf(secondLine)).toHaveCount(1);
    const rgbw = pixels.getByRole("radio", { name: "RGBW", exact: true });
    await rgbw.click();
    await expect(removeOf(spreadLine)).toHaveCount(1);
    for (const [of, name] of [
      [usbLine, "DMX USB Pro 2"],
      [spreadLine, `DDP to ${other.address}`],
    ] as const) await expectUnderFinger(removeOf(of), againOf(of, name), rgbw, [640, 800, 1280]);
    await afterEngine(outputsOf, "one press removes no output").toEqual(kept);

    /**
     * The operator removes the output of the line `of` with 2 presses, and the time goes on: its line goes. Each output that sends the first channel of `fixture` keeps its frames with no gap.
     * No removed output sends that channel.
     */
    const remove = async (of: Locator, name: string, fixture: string) => {
      await recording.mark();
      const from = await clock.now();
      await removeOf(of).click();
      await againOf(of, name).click();
      await expect(of).toHaveCount(0);
      await clock.advance(2 * (await framePeriod(ENGINE)));
      const { frames, rigs } = recording.read();
      const channel = rigs.at(-1)!.fixtures.find((each) => each.name === fixture)!.channels[0].name;
      check(expectNoDroppedFrames({ frames, rigs }, { fixture, channel, from, to: await clock.now() }));
    };

    // The operator corrects the output of the third device: a new output sends universes 2 to 3 to it, as RGB pixels.
    const oldLine = secondLine.filter({ hasText: "universe 2" });
    const newLine = secondLine.filter({ hasText: "universes 2 to 3" });
    await addOutput.getByRole("radio", { name: "DDP", exact: true }).click();
    await addOutput.getByLabel("IP address", { exact: true }).fill(third.address);
    await addOutput.getByLabel("First universe", { exact: true }).fill("2");
    await addOutput.getByLabel("Number of universes", { exact: true }).fill("2");
    await pixels.getByRole("radio", { name: "RGB", exact: true }).click();
    await addOutput.getByRole("button", { name: "Add output" }).click();
    await expect(newLine).toHaveCount(1);
    await clock.advance(await framePeriod(ENGINE));
    await afterFrames(frames.log, () => frameOf(third).size, "the third device gets frames of the new output").toBe(1023);
    const corrected = await outputsOf();

    // Remove the old output, then the new one. The third device stays lit while an output sends to it. Only its last frame is dark, and it gets no more frames. The other device keeps its frames and its values.
    const lit = third.frames();
    for (const of of [oldLine, newLine]) await remove(of, `DDP to ${third.address}`, "Mover");
    await afterEngine(outputsOf, "only the outputs of the third device go").toEqual(kept.map((output, at) => (at === one - 1 ? null : output)));
    await afterFrames(frames.log, () => frameOf(third), "the last frame of the third device is dark").toEqual({ type: 0x0b, size: 1023, lit: {} });
    const levels = frames().filter(({ device }) => device === third.name).slice(lit).map(({ channels }) => channels[AT - 1]);
    expect(levels, "only the last frame of the third device is dark").toEqual(levels.map((_, at) => (at === levels.length - 1 ? 0 : 255)));

    // UNDO: Undo gives the 2 outputs back, the last removed one first, and the third device gets 255 at 2/400 again. The next Undo takes the new output back: only its last frame is dark, and the old output sends to the third device.
    const dark = third.frames();
    /** The old output sends RGBW pixels. The device still shows the 1023 channels that it got from the new output. */
    const old = { type: 0x1b, size: 1023, lit: { [AT]: 255 } };
    const darkAgain = () => frames().filter(({ device }) => device === third.name).slice(dark).filter(({ channels }) => channels[AT - 1] !== 255);
    for (const [of, why] of [
      [newLine, "Undo gives the new output back"],
      [oldLine, "Undo gives the old output back"],
    ] as const) {
      await pressUndo(page);
      await expect(of, why).toHaveCount(1);
      await clock.advance(2 * (await framePeriod(ENGINE)));
      await afterFrames(frames.log, () => frameOf(third).lit, why).toEqual(old.lit);
    }
    await afterEngine(outputsOf, "the 2 outputs are as before").toEqual(corrected);
    expect(darkAgain(), "each frame of the third device is lit from the first Undo on").toEqual([]);
    await pressUndo(page);
    await expect(newLine, "Undo takes the new output back").toHaveCount(0);
    await afterEngine(outputsOf, "each output is as before the new one").toEqual(kept);
    await clock.advance(await framePeriod(ENGINE));
    await afterFrames(frames.log, () => darkAgain().map(({ channels }) => ({ size: channels.length, lit: channels.filter((value) => value > 0).length })), "only the last frame of the new output is dark").toEqual([{ size: 1023, lit: 0 }]);
    await clock.advance(await framePeriod(ENGINE));
    await afterFrames(frames.log, () => frameOf(third), "the old output sends to the third device").toEqual(old);
    expect(frameOf(other), "the other device keeps its values").toEqual(both);

    // The operator removes the old output again. The last frame of the third device is dark, and it gets no more frames.
    await remove(oldLine, `DDP to ${third.address}`, "Mover");
    await afterFrames(frames.log, () => frameOf(third), "the last frame of the third device is dark again").toEqual({ ...old, lit: {} });
    const [last, before] = [third.frames(), other.frames()];
    await clock.advance(2 * (await framePeriod(ENGINE)));
    expect(other.frames(), "the other device gets its frames").toBeGreaterThan(before);
    expect(frameOf(other), "the other device keeps its values").toEqual(both);
    expect(third.frames(), "the third device gets no more frames").toBe(last);

    // Remove the DMX USB Pro. Its last frame is the rig at rest: the colour macro of the Mover stays at 5, and the Mover is dark.
    await remove(usbLine, "DMX USB Pro 2", patched[0].name);
    await afterFrames(frames.log, usbFrame, "the last frame of the DMX USB Pro is dark").toEqual({ size: 513, lit: REST });
    const sentToUsb = selected.count(6);
    await clock.advance(2 * (await framePeriod(ENGINE)));
    expect(frameOf(other), "the other device keeps its values").toEqual(both);
    expect(selected.count(6), "the DMX USB Pro gets no more frames").toBe(sentToUsb);

    // The show file holds neither one. The desk opens a copy in a new engine: Cue stack 1 gives the other device the same values, and the 2 removed devices get no frame.
    const numbers = kept.flatMap((output, at) => (output && ![one, added].includes(at + 1) ? [at + 1] : []));
    await afterFile(show, () => (JSON.parse(readFileSync(show, "utf8")) as { outputs: Array<{ id: number }> }).outputs.map(({ id }) => id), "the show file holds the outputs that stay").toEqual(numbers);
    const copy = testInfo.outputPath("removed-outputs.bossylights");
    copyFileSync(show, copy);
    // KEEP-AWAKE: the operator closes the window, and the engine keeps the Mac awake with the same caffeinate. Before the desk opens the copy, each output of the first engine is removed.
    await page.goto("about:blank");
    await clock.advance(await framePeriod(ENGINE));
    await expectAwake(awake, "the window is closed");
    const again = await reopen(copy);
    await expectAwake([], "each output is removed");
    // The test answers a Remove output of the page, while `opening`, as the engine does when it opens a device for more than 10 seconds. That command does not go to the engine.
    let opening = true;
    await page.routeWebSocket(`ws://${again.engine}/api`, (client) => {
      const server = client.connectToServer();
      client.onMessage((message) => {
        const request: Request = JSON.parse(String(message));
        if (opening && typeof request === "object" && "Send" in request && typeof request.Send.command === "object" && "RemoveOutput" in request.Send.command) {
          opening = false;
          const refused: Reply = { Refused: { reason: "Opening" } };
          client.send(JSON.stringify(refused));
        } else server.send(message);
      });
    });
    await page.goto(`/?engine=ws://${again.engine}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    await useLayout(page, "Outputs");
    await expect(spreadLine).toHaveCount(1);
    for (const gone of [secondLine, usbLine]) await expect(gone).toHaveCount(0);
    await again.clock.advance(await framePeriod(again.engine));
    await afterFrames(frames.log, () => frameOf(other), "the other device is at rest after the desk opens the show").toEqual({ ...both, lit: REST });
    await toggle(page, 1, true);
    await again.clock.advance(await framePeriod(again.engine));
    await afterFrames(frames.log, () => frameOf(other), "Cue stack 1 gives the other device its values again").toEqual(both);
    expect({ third: third.frames(), usb: selected.count(6) }, "the removed devices get no frame").toEqual({ third: last, usb: sentToUsb });

    // The operator adds the third device again, with universes 5 and 6: Cue stack 1 gives the red pixel at 6/4. It is the only change since the desk opened the show.
    // UNDO: the operator turns on the debug mode of the output, and Undo takes the output back. Its last frame is dark, its line goes, and there is no other change to undo.
    // Then the operator adds the output again: it opens with no debug mode, as after Remove output.
    await useLayout(page, "Outputs");
    const wide = { type: 0x1b, size: 1024, lit: { [512 + 4]: 255 } };
    const addThird = async () => {
      await addOutput.getByRole("radio", { name: "DDP", exact: true }).click();
      await addOutput.getByLabel("IP address", { exact: true }).fill(third.address);
      await addOutput.getByLabel("First universe", { exact: true }).fill("5");
      await addOutput.getByLabel("Number of universes", { exact: true }).fill("2");
      await addOutput.getByRole("button", { name: "Add output" }).click();
      await expect(secondLine).toHaveCount(1);
      await again.clock.advance(await framePeriod(again.engine));
      await afterFrames(frames.log, () => frameOf(third), "Cue stack 1 gives the red pixel at 6/4").toEqual(wide);
    };
    await addThird();
    const debugMode = secondLine.locator('[data-testid^="debug-"]');
    await secondLine.getByRole("button", { name: "Debug" }).click();
    await expect(debugMode).toHaveCount(1);
    await pressUndo(page);
    await expect(secondLine).toHaveCount(0);
    await expect(undoOf(page), "Undo has no other change").toHaveAttribute("aria-disabled", "true");
    await again.clock.advance(2 * (await framePeriod(again.engine)));
    await afterFrames(frames.log, () => frameOf(third), "the last frame of the third device is dark after Undo").toEqual({ ...wide, lit: {} });
    const [gone, going] = [third.frames(), other.frames()];
    await again.clock.advance(2 * (await framePeriod(again.engine)));
    expect(other.frames(), "the other device gets its frames").toBeGreaterThan(going);
    expect(frameOf(other), "the other device keeps its values").toEqual(both);
    expect(third.frames(), "the third device gets no more frames").toBe(gone);
    await addThird();
    await expect(debugMode, "the new output opens with no debug mode").toHaveCount(0);

    // The operator adds a row of 2 pixels from 5/510 to 6/3: only this output sends both of its universes.
    await useLayout(page, "Patch");
    await name.fill("Row");
    await universe.fill("5");
    await address.fill("510");
    await patch.getByLabel("Columns", { exact: true }).fill("2");
    await patch.getByLabel("Rows", { exact: true }).fill("1");
    await patch.getByRole("button", { name: "Add pixel panel", exact: true }).click();
    await expect(patch.getByRole("listitem").filter({ hasText: "Row, Generic Pixel panel, 2 columns, 1 rows, 5/510" })).toHaveCount(1);
    await again.clock.advance(await framePeriod(again.engine));
    await afterFrames(frames.log, () => frameOf(third), "the third device keeps its values with the new row").toEqual(wide);

    // The desk refuses to remove that output while it still opens the output. The reason is in Outputs. The output stays, and the third device keeps its frames and its values.
    await useLayout(page, "Outputs");
    const alert = page.getByRole("region", { name: "Outputs", exact: true }).getByRole("alert");
    const outputsAgain = async () => (await query(again.engine)).project.outputs;
    const stay = await outputsAgain();
    const removeSecond = async () => {
      await removeOf(secondLine).click();
      await expect(alert).toHaveCount(0);
      await againOf(secondLine, `DDP to ${third.address}`).click();
    };
    const opensStill = "The desk still opens this output. Try again.";
    const keepsSending = async () => {
      const count = third.frames();
      await again.clock.advance(await framePeriod(again.engine));
      await afterFrames(frames.log, third.frames, "the third device gets frames").toBeGreaterThan(count);
      expect(frameOf(third), "the third device keeps its values").toEqual(wide);
    };
    await removeSecond();
    await expect(alert).toHaveText(opensStill);
    await expect(removeOf(secondLine)).toHaveCount(1);
    await afterEngine(outputsAgain, "the refused removal changes no output").toEqual(stay);
    await keepsSending();

    // Then the output goes, also when the row uses its universes. The row stays in the patch, and Undo gives the output back with the same values.
    await removeSecond();
    await expect(secondLine).toHaveCount(0);
    await expect(alert).toHaveCount(0);
    expect((await query(again.engine)).patch.map(({ name }) => name)).toContain("Row");
    await pressUndo(page);
    await expect(secondLine).toHaveCount(1);
    await afterEngine(outputsAgain, "Undo gives the output back").toEqual(stay);
    await keepsSending();
    opening = true;
    await removeSecond();
    await expect(alert).toHaveText(opensStill);

    // The next press is on another line, and the reason goes. The lines stay at their places, in a window that shows each line: the second press at the same place removes the output of that line.
    await page.setViewportSize({ width: 1280, height: 1600 });
    const confirm = againOf(spreadLine, `DDP to ${other.address}`);
    const place = await pressOn(removeOf(spreadLine), 0.5);
    await expect(alert).toHaveCount(0);
    await expect(confirm).toHaveCount(1);
    expect(await isAt(confirm, place), "the second press lands on the button after the reason goes").toBe(true);
    await page.mouse.click(place.x, place.y);
    await expect(spreadLine).toHaveCount(0);
    await afterFrames(frames.log, () => frameOf(other), "the last frame of the other device is dark").toEqual({ ...both, lit: REST });
  } finally {
    if (second !== undefined) await send(ENGINE, { RemoveOutput: { output: second } });
    if (spread !== undefined) await send(ENGINE, { RemoveOutput: { output: spread } });
    if (fixture !== undefined) {
      await send(ENGINE, { ReleaseIntensity: { target: { Fixture: { fixture } } } });
      await send(ENGINE, { Unpatch: { fixtures: [fixture] } });
    }
    if (found !== undefined) await send(ENGINE, { RemoveOutput: { output: found } });
    if (usb !== undefined) await send(ENGINE, { RemoveOutput: { output: usb } });
    if (output !== undefined) await send(ENGINE, { RemoveOutput: { output } });
    await Promise.all(widgets.map((widget) => widget.unplug()));
    udp.close();
    assertions?.end();
  }
});

// DESIGN-DEBT: 2 windows work faster than the picture. The first window does not show yet what the second one added, so only the engine can give the next free number: "+" and "Add output" of the 2 windows add 2 things.
test("while the picture is late, + and Add output in 2 windows add 2 layouts and 2 outputs, and none replaces the other", { tag: ["@DESIGN-DEBT"] }, async ({ page, context, engine, network }) => {
  const pictures = await latePictures(page, engine);
  const other = await context.newPage();
  const desks = [other, page];
  const devices = [await network.plug("Strip"), await network.plug("Strip")];
  for (const desk of desks) {
    await desk.goto(`/?engine=ws://${engine}/api`);
    await expect(desk.getByTestId("status")).toHaveText("connected");
    await useLayout(desk, "Outputs");
  }
  const has = async () => {
    const { layouts, project } = await query(engine);
    return { layouts: new Set(layouts.map(({ name }) => name)).size, outputs: project.outputs.filter((output) => output !== null).length };
  };
  const before = await has();
  pictures.hold();
  for (const [at, desk] of desks.entries()) {
    const add = desk.getByRole("button", { name: "Add output", exact: true });
    const fields = add.locator("..");
    await fields.getByLabel("IP address", { exact: true }).fill(devices[at].address);
    await fields.getByLabel("First universe", { exact: true }).fill("6");
    await add.click();
    await afterRequests(async () => (await has()).outputs, `Add output of window ${at + 1}`).toBe(before.outputs + at + 1);
  }
  for (const [at, desk] of desks.entries()) {
    await barOf(desk).getByRole("button", { name: "+", exact: true }).click();
    await afterRequests(async () => (await has()).layouts, `+ of window ${at + 1}`).toBe(before.layouts + at + 1);
  }
  pictures.show();
});
