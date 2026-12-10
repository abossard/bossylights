import { expect, test } from "../engine";
import { createSocket } from "node:dgram";
import { query, send, sent } from "../api";
import { plugWidget, type Widget } from "../widget";

// W1a (Q51): the operator adds a DDP output in the UI on universe 1. Its debug mode (Q50) shows each channel at rest.
// In the garage rig (Q58), only the Mover sends a value at rest: 5 at 1/21.
// OUT-USB-PRO (Q36): then the engine finds two DMX USB Pro adapters, and output setup lists each one.
// The operator selects the second one and adds it on universe 1. Its debug mode shows the same values, and only that adapter gets them.
// OUT-DDP-FIND (Q36): then two DDP devices come on the network. Output setup lists each one with its IP address (A 5).
// The operator selects the second one, which fills its IP address, and adds it on universe 1. Its debug mode shows the same values, and only that device gets them.
test("add a DDP output, then a DMX USB Pro and a DDP device that the desk finds, on universe 1: the output list shows each, and its debug mode sends each channel at rest", { tag: ["@OUT-DDP", "@OUT-USB-PRO", "@OUT-DDP-FIND"] }, async ({ page, engine: ENGINE, adapters, network }) => {
  const udp = createSocket("udp4");
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const to = `127.0.0.1:${udp.address().port}`;
  let output: number | undefined;
  let usb: number | undefined;
  let found: number | undefined;
  const widgets: Widget[] = [];
  try {
    await page.goto(`/?engine=ws://${ENGINE}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");

    // The Patch also has a Universe field (W1b): find the fields next to "Add output".
    const addOutput = page.getByRole("button", { name: "Add output" }).locator("..");
    await addOutput.getByRole("radio", { name: "DDP" }).click();
    await addOutput.getByLabel("IP address", { exact: true }).fill(to);
    await addOutput.getByLabel("Universe", { exact: true }).fill("1");
    await addOutput.getByRole("button", { name: "Add output" }).click();

    const line = page.getByTestId("outputs").getByRole("listitem").filter({ hasText: `DDP to ${to}` });
    await expect(line).toHaveCount(1);

    await line.getByRole("button", { name: "Debug" }).click();
    const debug = line.locator('[data-testid^="debug-"]');
    await expect(debug).toHaveCount(1);
    output = Number((await debug.getAttribute("data-testid"))?.slice("debug-".length));
    expect(Number.isInteger(output) && output >= 1).toBe(true);

    // The debug mode of the output: the bytes that it sends start at address 1 of universe 1. Each one is 0, but 5 at 1/21.
    // Poll: another test file can hold a channel of universe 1 for a short time.
    await expect
      .poll(async () => {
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
    await addOutput.getByLabel("Universe", { exact: true }).fill("1");
    await addOutput.getByRole("button", { name: "Add output" }).click();

    const usbLine = page.getByTestId("outputs").getByRole("listitem").filter({ hasText: "DMX USB Pro 2" });
    await expect(usbLine).toHaveCount(1);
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
    await expect
      .poll(async () => {
        const { first, bytes } = await sent(ENGINE, added);
        return { first, full: bytes.length >= 512, at21: bytes[20], lit: bytes.filter((value) => value !== 0).length };
      })
      .toEqual({ first: 1, full: true, at21: 5, lit: 1 });
    await expect(usbDebug.locator("[data-channel]")).toHaveCount(1);
    await expect(usbDebug.locator('[data-channel="1/21"]')).toHaveAttribute("data-value", "5");

    // The selected adapter gets these values as "send DMX" messages (label 6): the start code 0, then 512 channels.
    // The other adapter gets no DMX.
    await expect
      .poll(() => {
        const data = selected.last(6) ?? [];
        return { size: data.length, start: data[0], at21: data[21], lit: data.filter((value) => value !== 0).length };
      })
      .toEqual({ size: 513, start: 0, at21: 5, lit: 1 });
    expect(plain.count(6)).toBe(0);

    // Output setup lists each DDP device that answers the discovery query of the desk, with its IP address. No device: none.
    // The desk asks the network again after some seconds, so a new device can need more than the usual 5 s to come into the list.
    const ddpDevices = addOutput.getByRole("radio", { name: /^DDP / });
    await expect(ddpDevices).toHaveCount(0);
    const [other, chosen] = [await network.plug("Strip"), await network.plug("Panel")];
    await expect(ddpDevices).toHaveCount(2, { timeout: 10_000 });
    await expect(addOutput.getByRole("radio", { name: `DDP ${other.address}`, exact: true })).toHaveCount(1);
    await expect(addOutput.getByRole("radio", { name: `DDP ${chosen.address}`, exact: true })).toHaveCount(1);

    // Select the second device. Its IP address fills the field, in place of the address that the operator typed before.
    await addOutput.getByRole("radio", { name: `DDP ${chosen.address}`, exact: true }).click();
    await expect(addOutput.getByLabel("IP address", { exact: true })).toHaveValue(chosen.address);
    await addOutput.getByLabel("Universe", { exact: true }).fill("1");
    await addOutput.getByRole("button", { name: "Add output" }).click();

    const foundLine = page.getByTestId("outputs").getByRole("listitem").filter({ hasText: `DDP to ${chosen.address}` });
    await expect(foundLine).toHaveCount(1);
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
    await expect
      .poll(async () => {
        const { first, bytes } = await sent(ENGINE, ddp);
        return { first, full: bytes.length >= 512, at21: bytes[20], lit: bytes.filter((value) => value !== 0).length };
      })
      .toEqual({ first: 1, full: true, at21: 5, lit: 1 });
    await expect(foundDebug.locator("[data-channel]")).toHaveCount(1);
    await expect(foundDebug.locator('[data-channel="1/21"]')).toHaveAttribute("data-value", "5");

    // The selected device gets these values as DDP frames of RGBW pixels (data type 0x1B): 512 channels from offset 0.
    // The other device gets no frame.
    await expect
      .poll(() => {
        const frame = chosen.last();
        return { type: frame?.type, size: frame?.channels.length, at21: frame?.channels[20], lit: frame?.channels.filter((value) => value !== 0).length };
      })
      .toEqual({ type: 0x1b, size: 512, at21: 5, lit: 1 });
    expect(other.frames()).toBe(0);
  } finally {
    if (found !== undefined) await send(ENGINE, { RemoveOutput: { output: found } });
    if (usb !== undefined) await send(ENGINE, { RemoveOutput: { output: usb } });
    if (output !== undefined) await send(ENGINE, { RemoveOutput: { output } });
    await Promise.all(widgets.map((widget) => widget.unplug()));
    udp.close();
  }
});
