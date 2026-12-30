// The garage rig with its 2 outputs and a fake device at each one, for the tests that change a device while the desk runs.
// Output 1 is a DDP device with the 4 LED Matrix lines, universes 2 to 5. Output 2 is a DMX USB Pro with the other 5 fixtures, universe 1.
import type { Page } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { send, useApcMini } from "./api";
import { record, toggle } from "./cue-stacks";
import type { DdpDevice } from "./ddp";
import { expect, test as base } from "./engine";
import type { Frame } from "./frames";
import { programmerOf, showFader, useLayout } from "./layout";
import { afterEmitted, settled } from "./settled";
import { plugWidget, type Widget } from "./widget";

export const DDP_OUTPUT = 1;
export const USB_OUTPUT = 2;
/** The fixtures of output 2, then the fixtures of output 1, by their numbers from 1. */
export const DMX_LIGHTS = ["Mover", "Haze", "UV wash", "Ball", "Strobe"];
export const STRIPS = [1, 2, 3, 4].map((line) => `LED Matrix line ${line}`);
export const LIGHTS = [...DMX_LIGHTS, ...STRIPS];

export const USB_SERIAL = "EN000001";
/** The DMX USB Pro that the test unplugged, as the clock names it. */
export const USB_GONE = `DMX USB Pro ${USB_SERIAL}, not plugged`;

/** Each channel that is not 0, with its value. Address 1 of the first universe is channel 1. */
export const lit = (channels: number[]) => channels.flatMap((value, at) => (value > 0 ? [[at + 1, value]] : []));
export const AT_REST = [[21, 5]];
export const UV_WASH = [[21, 5], [27, 255]];

/** Each pixel of LED Matrix line 2 in red: red, green, blue, white. It is the second universe of output 1. */
export const RED_LINE = Array.from({ length: 80 }, (_, pixel) => [512 + 4 * pixel + 1, 255]);

/** What a device got in a row of frames: how many frames, each different frame, and each different time between 2 frames in ms of the engine time. */
const got = (frames: Frame[]) => ({
  count: frames.length,
  values: [...new Set(frames.map(({ channels }) => JSON.stringify(lit(channels))))].sort().map((values) => JSON.parse(values) as number[][]),
  gaps: [...new Set(frames.slice(1).map((frame, at) => Math.round(frame.t! - frames[at].t!)))].sort((a, b) => a - b),
});
/** The time from the last frame before `now` to its first one, in ms of the engine time. */
const waitBefore = (all: Frame[], now: Frame[]) => (now.length > 0 && all.length > now.length ? now[0].t! - all[all.length - now.length - 1].t! : 0);
export type Got = ReturnType<typeof got>;

/** The Red of the Strobe, which the chase of the test takes from 255 to 0 and back in 1 beat. */
const STROBE_RED = 81;
const RED_HALF = 128;
/** The engine time of each frame in which Red goes up through its half. */
const passesIn = (frames: Frame[]) => frames.slice(1).flatMap(({ channels, t }, at) => (frames[at].channels[STROBE_RED - 1] < RED_HALF && channels[STROBE_RED - 1] >= RED_HALF ? [t!] : []));
/** What both devices got. `passes` is the engine time of each frame of the DMX USB Pro in which a new pass of the chase on the Strobe begins. `waits` is the time that each device had no frame before the first one of the span. */
export type Span = { usb: Got; strips: Got; passes: number[]; waits: { usb: number; strips: number } };

/** The pages whose messages to the engine wait in the test (`slowWindow`). */
export const slow = new Set<Page>();

/** Ends when the engine has the answer of the page to the picture that it shows: the page tells the engine which picture it drew. The first wait ends with the picture, and the second one with the message after it. */
export async function drawn(page: Page) {
  if (slow.has(page)) return;
  await settled(page);
  await settled(page);
}

/**
 * The garage rig with its 2 outputs, and `extra` in its show file. Both devices are there before the engine starts. The time goes on only after the page drew the last picture (`drawn`).
 * `spanOf` gives what each device got while `act` runs, without the device `gone`, which gets no frame.
 */
export const test = base.extend<{ extra: object; devices: { strips: DdpDevice; usb: Widget }; spanOf: (act: () => Promise<unknown>, gone?: string) => Promise<Span> }>({
  clockMode: "virtual",
  extra: [{}, { option: true }],
  clock: async ({ clock, page }, use) => {
    await use({
      ...clock,
      advance: async (ms, gone) => {
        await drawn(page);
        await clock.advance(ms, gone);
      },
    });
    slow.delete(page);
  },
  devices: async ({ network, adapters }, use) => use({ strips: await network.plug("LED Matrix"), usb: await plugWidget(adapters, USB_SERIAL) }),
  show: async ({ show, extra, devices }, use) => {
    const rig = { ...JSON.parse(readFileSync(show, "utf8")), ...extra };
    rig.outputs = [
      { id: DDP_OUTPUT, kind: { Ddp: { address: devices.strips.address, color: "Rgbw" } }, rate: "60", universes: [2, 3, 4, 5] },
      { id: USB_OUTPUT, kind: { DmxUsbPro: { adapter: 1 } }, rate: "44", universes: [1] },
    ];
    writeFileSync(show, JSON.stringify(rig));
    await use(show);
  },
  spanOf: async ({ frames, clock, devices: { strips, usb } }, use) => {
    const of = (name: string) => frames().filter(({ device }) => device === name);
    await use(async (act, gone) => {
      await clock.now(gone);
      const [usbBefore, stripsBefore] = [of(usb.name).length, of(strips.name).length];
      await act();
      const [usbAll, stripsAll] = [of(usb.name), of(strips.name)];
      const [usbNow, stripsNow] = [usbAll.slice(usbBefore), stripsAll.slice(stripsBefore)];
      return { usb: got(usbNow), strips: got(stripsNow), passes: passesIn(usbNow), waits: { usb: waitBefore(usbAll, usbNow), strips: waitBefore(stripsAll, stripsNow) } };
    });
  },
});

/** The operator opens the desk. A button of the APC mini mk2 has a mapping, and no controller is plugged in. */
export async function openDesk({ page, engine }: { page: Page; engine: string }) {
  await useApcMini(engine);
  expect(await send(engine, { MapControl: { input: 1, control: "Below 1", shift: false, action: { Layout: { name: "Outputs" } }, press: null, colour: null, ready: null, running: null } })).toBe("Accepted");
  await page.goto(`/?engine=ws://${engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
}

/** The operator opens the desk, records Cue stack 1, the UV wash at full, and sets LED Matrix line 2 to red in the programmer. A show that has Cue stack 1 needs no record: he starts it. */
export async function light({ page, engine, show }: { page: Page; engine: string; show: string }) {
  await openDesk({ page, engine });
  if (readFileSync(show, "utf8").includes('"Cue stack 1"')) await toggle(page, 1, true);
  else await record(page, show, "UV wash", 100, 1);
  await useLayout(page, "Programmer");
  const line = programmerOf(page).getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: "LED Matrix line 2", exact: true });
  await line.click();
  await expect(line).toHaveAttribute("aria-pressed", "true");
  await showFader(page, "Red");
  const red = programmerOf(page).getByRole("slider", { name: "Red", exact: true });
  await red.press("End");
  await expect(red).toHaveAttribute("aria-valuenow", "100");
}

/** The operator plugs a DMX USB Pro in, by default the one of output 2. It ends when the desk opened it: the desk asks for its settings (label 3). */
export async function plugAgain({ adapters }: { adapters: string }, serial = USB_SERIAL): Promise<Widget> {
  const back = await plugWidget(adapters, serial);
  await afterEmitted(back.messages, "message", () => back.count(3), "the desk opens the DMX USB Pro that is plugged in again").toBeGreaterThan(0);
  return back;
}

/** A cue with `count` lights from light `light` at `intensity` percent and with `more` values, held for `hold` seconds. */
export const cue = (light: number, count: number, intensity: number, hold = 0, more = {}) => ({ entries: [{ light, count, values: { intensity, ...more } }], fade_in: 0, hold });
export const stackOf = (look: number, ...cues: object[]) => cues.map((cue) => ({ look, name: `Cue stack ${look}`, cue }));

/** A button of 2 x 2 cells in Execute for each cue stack. */
export const placesOf = (...looks: number[]) => looks.map((look) => ({ look, page: 1, cell: [2 * look - 1, 5], columns: 2, rows: 2, press: "Toggle", held: "AtOnce", playback: "Button", start: "Now" }));
/** Cue stack 1 lights only the UV wash. */
export const WASH_ONLY = stackOf(1, cue(5, 1, 100));
/**
 * Cue stack 2 lights each light.
 * The rig has 337 lights: 16 of the Mover, the Haze, the UV wash and the Ball, then the Strobe and the pixels of the LED Matrix, which give light only with a colour.
 */
export const ALL = stackOf(2, { ...cue(1, 16, 100), entries: [...cue(1, 16, 100).entries, ...cue(17, 321, 100, 0, { colour: { red: 100, green: 100, blue: 100 } }).entries] });
