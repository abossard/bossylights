import { expect, test } from "../engine";
import { createSocket } from "node:dgram";
import { framePeriod, query, send, sent } from "../api";
import type { DdpDevice } from "../ddp";
import { plugWidget, type Widget } from "../widget";
import { useLayout } from "../layout";
import { afterEngine, afterFrames } from "../settled";

const DIMMER = { maker: "Proel", model: "Analogue Dimmer 6Ch", mode: "1Ch Group Mode" };
const AT = 400;

// W1a (Q51): the operator adds a DDP output in the UI on universe 1. Its debug mode (Q50) shows each channel at rest.
// In the garage rig (Q58), only the Mover sends a value at rest: 5 at 1/21.
// OUT-USB-PRO (Q36): then the engine finds two DMX USB Pro adapters, and output setup lists each one.
// The operator selects the second one and adds it on universe 1. Its debug mode shows the same values, and only that adapter gets them.
// OUT-DDP-FIND (Q36): then two DDP devices come on the network. Output setup lists each one with its IP address (A 5).
// The operator selects the second one, which fills its IP address, and adds it on universe 1. Its debug mode shows the same values, and only that device gets them.
// OUT-UNIVERSES (Q36): then the operator patches a dimmer at 2/400 at full. The other device on universes 1 and 2 sends both, and a third device on universe 2 sends universe 2 only.
// DDP-COLOUR (owner, 2026-12-22): then the operator picks RGB for a fourth device on universe 6: it gets RGB pixels, and pixel 2 in red gives 255, 0, 0 at channels 4 to 6.
// An RGB output sends 510 of the 512 channels, so the desk refuses a fixture on 6/511, and an RGB output on universe 7 with a fixture on 7/512. It names the channels that do not go out.
test("add a DDP output, then a DMX USB Pro and a DDP device that the desk finds, on universe 1, then DDP devices on universes 1 and 2 and on universe 2: the output list shows each, and its debug mode sends each universe", { tag: ["@OUT-DDP", "@OUT-USB-PRO", "@OUT-DDP-FIND", "@OUT-UNIVERSES", "@QUEUE-DELTA", "@PATCH-RIG", "@DDP-COLOUR"] }, async ({ page, engine: ENGINE, adapters, network, clock, frames }) => {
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
  try {
    await page.goto(`/?engine=ws://${ENGINE}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");

    await useLayout(page, "Outputs");
    // The Patch also has a Universe field (W1b): find the fields next to "Add output".
    const addOutput = page.getByRole("button", { name: "Add output" }).locator("..");
    await addOutput.getByRole("radio", { name: "DDP" }).click();
    await addOutput.getByLabel("IP address", { exact: true }).fill(to);
    await addOutput.getByLabel("First universe", { exact: true }).fill("1");
    await addOutput.getByRole("button", { name: "Add output" }).click();

    const line = page.getByTestId("outputs").getByRole("listitem").filter({ hasText: `DDP to ${to}` });
    await expect(line).toHaveCount(1);
    await clock.advance(await framePeriod(ENGINE));

    await line.getByRole("button", { name: "Debug" }).click();
    const debug = line.locator('[data-testid^="debug-"]');
    await expect(debug).toHaveCount(1);
    output = Number((await debug.getAttribute("data-testid"))?.slice("debug-".length));
    expect(Number.isInteger(output) && output >= 1).toBe(true);

    // The debug mode of the output: the bytes that it sends start at address 1 of universe 1. Each one is 0, but 5 at 1/21.
    // Poll: another test file can hold a channel of universe 1 for a short time.
    await afterEngine(async () => {
        const { first, bytes } = await sent(ENGINE, output!);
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

    await usbLine.getByRole("button", { name: "Debug" }).click();
    const usbDebug = usbLine.locator('[data-testid^="debug-"]');
    await expect(usbDebug).toHaveCount(1);
    const added = Number((await usbDebug.getAttribute("data-testid"))?.slice("debug-".length));
    expect(Number.isInteger(added) && added >= 1 && added !== output).toBe(true);
    usb = added;

    // The engine has the output that the operator added: the second adapter, on universe 1.
    expect((await query(ENGINE)).project.outputs[added - 1]).toEqual({ Kind: { kind: { DmxUsbPro: { adapter: 2 } }, universes: { first: 1, count: 1 } } });

    // The debug mode of the DMX USB Pro: the same 512 channels of universe 1, each 0, but 5 at 1/21.
    await afterEngine(async () => {
        const { first, bytes } = await sent(ENGINE, added);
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
    expect((await query(ENGINE)).project.outputs[ddp - 1]).toEqual({ Kind: { kind: { Ddp: { address: chosen.address, color: "Rgbw" } }, universes: { first: 1, count: 1 } } });

    // The debug mode of the DDP device: the same 512 channels of universe 1, each 0, but 5 at 1/21.
    await afterEngine(async () => {
        const { first, bytes } = await sent(ENGINE, ddp);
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
    const programmer = page.getByRole("region", { name: "Programmer" });
    await programmer.getByRole("button", { name: patched[0].name, exact: true }).click();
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
    expect((await query(ENGINE)).project.outputs[two - 1]).toEqual({ Kind: { kind: { Ddp: { address: other.address, color: "Rgbw" } }, universes: { first: 1, count: 2 } } });

    // The debug mode of this output: 1024 channels, universe 1 then universe 2. Each one is 0, but 5 at 1/21 and 255 at 2/400.
    await afterEngine(async () => {
        const { first, bytes } = await sent(ENGINE, two);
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
    expect((await query(ENGINE)).project.outputs[one - 1]).toEqual({ Kind: { kind: { Ddp: { address: third.address, color: "Rgbw" } }, universes: { first: 2, count: 1 } } });

    // The debug mode of this output: the 512 channels of universe 2, from 2/1. Each one is 0, but 255 at 2/400. The Mover of universe 1 is not there.
    await afterEngine(async () => {
        const { first, bytes } = await sent(ENGINE, one);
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
    expect(await outputsOf()).toContainEqual({ Kind: { kind: { Ddp: { address: fourth.address, color: "Rgb" } }, universes: { first: 6, count: 1 } } });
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
    await programmer.getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: "Pixel", exact: true }).click();
    const red = programmer.getByRole("slider", { name: "Red", exact: true });
    await red.press("End");
    await expect(red).toHaveAttribute("aria-valuenow", "100");
    const inRed = { type: 0x0b, size: 510, lit: { 4: 255 } };
    await afterFrames(frames.log, () => frameOf(fourth)).toEqual(inRed);

    // Add the dimmer at 6/511, a channel that the RGB output does not send. The desk refuses it and names the channels. The patch and the frame do not change.
    await useLayout(page, "Patch");
    const rig = (await query(ENGINE)).patch;
    await name.fill("Edge");
    await universe.fill("6");
    await address.fill("511");
    await patch.getByRole("button", { name: "Add fixture" }).click();
    await expect(patch.getByRole("alert")).toContainText("6/511 and 6/512");
    await afterEngine(async () => (await query(ENGINE)).patch).toEqual(rig);
    expect(frameOf(fourth)).toEqual(inRed);

    // Add it at 7/512. An RGB output on universe 7 does not send that channel: the desk refuses the output, and names the channels and the fixture. The outputs do not change.
    await universe.fill("7");
    await address.fill("512");
    await patch.getByRole("button", { name: "Add fixture" }).click();
    await expect(patch.getByRole("listitem").filter({ hasText: `Edge, ${DIMMER.maker} ${DIMMER.model}, ${DIMMER.mode}, 7/512` })).toHaveCount(1);
    await expect(patch.getByRole("alert")).toHaveCount(0);
    await useLayout(page, "Outputs");
    const outputs = await outputsOf();
    const fifth = await network.plug("Edge");
    await addOutput.getByRole("radio", { name: `DDP ${fifth.address}`, exact: true }).click();
    await addOutput.getByLabel("First universe", { exact: true }).fill("7");
    await pixels.getByRole("radio", { name: "RGB", exact: true }).click();
    await addOutput.getByRole("button", { name: "Add output" }).click();
    await expect(addOutput.getByRole("alert")).toContainText("7/511 and 7/512");
    await expect(addOutput.getByRole("alert")).toContainText("Edge");
    await afterEngine(outputsOf).toEqual(outputs);

    // Pick RGBW and press again: the output is there, and the device gets the 512 channels of universe 7.
    await pixels.getByRole("radio", { name: "RGBW", exact: true }).click();
    await addOutput.getByRole("button", { name: "Add output" }).click();
    await expect(page.getByTestId("outputs").getByRole("listitem").filter({ hasText: `DDP to ${fifth.address}` })).toHaveCount(1);
    await expect(addOutput.getByRole("alert")).toHaveCount(0);
    await clock.advance(await framePeriod(ENGINE));
    expect(await outputsOf()).toContainEqual({ Kind: { kind: { Ddp: { address: fifth.address, color: "Rgbw" } }, universes: { first: 7, count: 1 } } });
    await afterFrames(frames.log, () => frameOf(fifth)).toEqual({ type: 0x1b, size: 512, lit: {} });
  } finally {
    if (second !== undefined) await send(ENGINE, { RemoveOutput: { output: second } });
    if (spread !== undefined) await send(ENGINE, { RemoveOutput: { output: spread } });
    if (fixture !== undefined) {
      await send(ENGINE, { ReleaseIntensity: { target: { Fixture: { fixture } } } });
      await send(ENGINE, { Unpatch: { fixture } });
    }
    if (found !== undefined) await send(ENGINE, { RemoveOutput: { output: found } });
    if (usb !== undefined) await send(ENGINE, { RemoveOutput: { output: usb } });
    if (output !== undefined) await send(ENGINE, { RemoveOutput: { output } });
    await Promise.all(widgets.map((widget) => widget.unplug()));
    udp.close();
  }
});
