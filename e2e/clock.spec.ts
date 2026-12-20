import type { Page } from "@playwright/test";
import type { OutputKind } from "../ui/src/engine-api.ts";
import { framePeriod, send } from "./api";
import { expect, test } from "./engine";
import { useLayout } from "./layout";
import { afterFrames } from "./settled";
import type { Frame } from "./frames";
import { plugWidget } from "./widget";

// CLOCK-UI (DESIGN 3.2): the engine of a test runs in virtual time. Its time moves only for a request and for `clock.advance(ms)`.
// `clock.advance` runs the span in one request, gives each frame at a fake device its engine time `t`, and moves the browser clock by the span.

// The spans of the tests of the clock are their requirements: advance 1 s, advance 1 minute, advance 250 ms.
const SECOND_MS = 1000;
const MINUTE_MS = 60_000;
const SPAN_MS = 250;

/** Sets `output` on universe 1 at `rate` frames a second. */
const setOutput = async (engine: string, output: number, kind: OutputKind, rate: "44" | "60") =>
  expect(await send(engine, { SetOutput: { output, kind, universes: { first: 1, count: 1 }, rate } })).toBe("Accepted");

/** The time of the browser clock in milliseconds. In virtual time it moves only with `clock.advance`. */
const browserTime = (page: Page): Promise<number> => page.evaluate(() => new Date().getTime());

/** The time between each 2 frames that follow each other. */
const intervals = (frames: Frame[]): number[] => frames.slice(1).map((frame, at) => frame.t! - frames[at].t!);

test.describe("in virtual time", () => {
  test.use({ clockMode: "virtual" });

  test("select the Mover and set the intensity to full, then advance 1 s: the engine time stood still until then. The DDP device gets each frame of 60 a second and the DMX USB Pro each frame of 44 a second, each with its engine time and 255 at 1/6, and the browser clock moves 1 s", { tag: ["@CLOCK-UI"] }, async ({ page, engine, adapters, network, frames, clock }) => {
    await page.goto(`/?engine=ws://${engine}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    const [device, widget] = [await network.plug("Strip"), await plugWidget(adapters, "EN000001")];
    const of = (name: string): Frame[] => frames().filter((frame) => frame.device === name);
    try {
      // Each request runs 1 engine frame. The next advance gives these frames their engine time.
      await setOutput(engine, 1, { Ddp: { address: device.address, color: "Rgb" } }, "60");
      await setOutput(engine, 2, { DmxUsbPro: { adapter: 1 } }, "44");
      await clock.advance(await framePeriod(engine));

      // The engine time stands still: no frame comes while the desk finds a second DDP device on the real clock, and output setup lists it.
      const still = frames().length;
      const found = await network.plug("Strip");
      await useLayout(page, "Outputs");
      const addOutput = page.getByRole("button", { name: "Add output" }).locator("..");
      await expect(addOutput.getByRole("radio", { name: `DDP ${found.address}`, exact: true })).toHaveCount(1);
      expect(frames()).toHaveLength(still);

      // Select the Mover in the programmer and set the intensity to full: 1 engine frame with 255 at 1/6, the dimmer of the Mover.
      await useLayout(page, "Programmer");
      const programmer = page.getByRole("region", { name: "Programmer" });
      const mover = programmer.getByRole("button", { name: "Mover", exact: true });
      await mover.click();
      await expect(mover).toHaveAttribute("aria-pressed", "true");
      const intensity = programmer.getByRole("slider", { name: "Intensity" });
      await intensity.focus();
      await intensity.press("End");
      await expect(intensity).toHaveAttribute("aria-valuenow", "100");
      await clock.advance(await framePeriod(engine));

      // Advance 1 s. Each frame of both devices has its engine time, in order, and 255 at 1/6. No frame is missing.
      // A request of the UI also runs 1 engine frame, so the span can have more frames.
      const start = Math.max(...frames().map((frame) => frame.t!));
      const browser = await browserTime(page);
      await clock.advance(SECOND_MS);
      expect(frames().filter((frame) => frame.t === undefined)).toEqual([]);
      const ddp = of(device.name).filter((frame) => frame.t! > start);
      const usbPro = of(widget.name).filter((frame) => frame.t! > start);
      expect(ddp.length).toBeGreaterThanOrEqual(60);
      expect(usbPro.length).toBeGreaterThanOrEqual(44);
      expect([...ddp, ...usbPro].filter((frame) => frame.channels[5] !== 255)).toEqual([]);
      for (const interval of intervals(ddp)) expect(interval).toBeCloseTo(1000 / 60, 0);
      for (const interval of intervals(usbPro)) expect(interval).toBeCloseTo(1000 / 44, 0);

      // The browser clock moved 1 s with the engine time.
      const moved = (await browserTime(page)) - browser;
      expect(moved).toBeGreaterThanOrEqual(1000);
    } finally {
      await widget.unplug();
    }
  });

  test("advance 1 minute: the browser clock moves 1 minute", { tag: ["@CLOCK-UI"] }, async ({ page, engine, clock }) => {
    await page.goto(`/?engine=ws://${engine}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    const browser = await browserTime(page);
    await clock.advance(MINUTE_MS);
    const moved = (await browserTime(page)) - browser;
    expect(moved).toBeGreaterThanOrEqual(60_000);
  });

  test("press the layouts and the Mover in the real UI with no advance: the browser clock stands still. Advance 250 ms: it moves 250 ms", { tag: ["@CLOCK-UI"] }, async ({ page, engine, clock }) => {
    await page.goto(`/?engine=ws://${engine}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    const browser = await browserTime(page);

    // Each press takes real time. The browser clock reads the same before and after, also on a layout that the press opens later.
    await useLayout(page, "Programmer");
    const programmer = page.getByRole("region", { name: "Programmer" });
    const mover = programmer.getByRole("button", { name: "Mover", exact: true });
    await mover.click();
    await expect(mover).toHaveAttribute("aria-pressed", "true");
    await mover.click();
    await expect(mover).toHaveAttribute("aria-pressed", "false");
    await useLayout(page, "Outputs");
    await useLayout(page, "Show");
    expect(await browserTime(page)).toBe(browser);

    // Only an advance moves it, by the advanced time, in one step.
    await clock.advance(SPAN_MS);
    expect((await browserTime(page)) - browser).toBe(250);
  });

  test("a DDP device that gets no frame fails the advance of 1 s, with its output and the engine time of the full span", { tag: ["@CLOCK-UI"] }, async ({ engine, network, clock }) => {
    const device = await network.plug("Strip");
    await setOutput(engine, 1, { Ddp: { address: device.address, color: "Rgb" } }, "60");
    await clock.advance(await framePeriod(engine));
    await device.unplug();
    const failed = await clock.advance(SECOND_MS).then(() => undefined, (error: Error) => error.message);
    const span = new RegExp(`^output 1 \\(${device.name}\\) got 0 of \\d+ frames of the engine time from ([\\d.]+) ms to ([\\d.]+) ms$`).exec(failed ?? "");
    expect(span, failed).not.toBeNull();
    expect(Number(span![2]) - Number(span![1])).toBeCloseTo(1000, 6);
  });
});

test.describe("with the real-time clock", () => {
  test.use({ clockMode: "real" });

  test("the frames come with no advance, and they have no engine time", { tag: ["@CLOCK-UI"] }, async ({ engine, network, frames, clock }) => {
    const device = await network.plug("Strip");
    const rate = "60";
    await setOutput(engine, 1, { Ddp: { address: device.address, color: "Rgb" } }, rate);
    const before = device.frames();
    await afterFrames(frames.log, () => device.frames()).toBeGreaterThan(before);
    // With the real-time clock the picture of the engine can come later than the frames of the device. Thus the frame period comes from the rate of the output.
    await clock.advance(Math.ceil(1000 / Number(rate)));
    expect(frames().filter((frame) => frame.t !== undefined)).toEqual([]);
  });
});
