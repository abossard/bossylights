// The garage rig with its 2 outputs and a fake device at each one, for the tests that change a device while the desk runs.
// Output 1 is a DDP device with the 4 LED Matrix lines, universes 2 to 5. Output 2 is a DMX USB Pro with the other 5 fixtures, universe 1.
import type { Page } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import type { DdpDevice } from "./ddp";
import { test as base } from "./engine";
import { afterEmitted, settled } from "./settled";
import { plugWidget, type Widget } from "./widget";

export const DDP_OUTPUT = 1;
export const USB_OUTPUT = 2;
export const USB_SERIAL = "EN000001";
/** The DMX USB Pro that the test unplugged, as the clock names it. */
export const USB_GONE = `DMX USB Pro ${USB_SERIAL}, not plugged`;

/** Ends when the engine has the answer of the page to the picture that it shows: the page tells the engine which picture it drew. The first wait ends with the picture, and the second one with the message after it. */
async function drawn(page: Page) {
  await settled(page);
  await settled(page);
}

/**
 * The garage rig with its 2 outputs. Both devices are there before the engine starts. The time goes on only after the page drew the last picture (`drawn`).
 */
export const test = base.extend<{ devices: { strips: DdpDevice; usb: Widget } }>({
  clockMode: "virtual",
  clock: async ({ clock, page }, use) => {
    await use({
      ...clock,
      advance: async (ms, gone) => {
        await drawn(page);
        await clock.advance(ms, gone);
      },
    });
  },
  devices: async ({ network, adapters }, use) => use({ strips: await network.plug("LED Matrix"), usb: await plugWidget(adapters, USB_SERIAL) }),
  show: async ({ show, devices }, use) => {
    const rig = JSON.parse(readFileSync(show, "utf8"));
    rig.things.push(
      { id: 2, is: { Output: { number: DDP_OUTPUT, name: "LED controller", device: { Ddp: { address: devices.strips.address, color: "Rgbw" } }, universes: [2, 3, 4, 5], rate: "60" } } },
      { id: 3, is: { Output: { number: USB_OUTPUT, name: "DMX USB Pro", device: { DmxUsbPro: { adapter: 1 } }, universes: [1], rate: "44" } } },
    );
    writeFileSync(show, JSON.stringify(rig));
    await use(show);
  },
});

/** The operator plugs a DMX USB Pro in, by default the one of output 2. It ends when the desk opened it: the desk asks for its settings (label 3). */
export async function plugAgain({ adapters }: { adapters: string }, serial = USB_SERIAL): Promise<Widget> {
  const back = await plugWidget(adapters, serial);
  await afterEmitted(back.messages, "message", () => back.count(3), "the desk opens the DMX USB Pro that is plugged in again").toBeGreaterThan(0);
  return back;
}
