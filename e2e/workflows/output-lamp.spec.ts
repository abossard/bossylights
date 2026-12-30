import { expect, test } from "../engine";
import type { Locator, Page } from "@playwright/test";
import { createSocket } from "node:dgram";
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { connect, createServer, type AddressInfo, type Socket } from "node:net";
import { framePeriod, query, request, send, sent } from "../api";
import { record, stack, toggle } from "../cue-stacks";
import { plugWidget, type Widget } from "../widget";
import { barOf, boxOf, expectGreen, expectLamp, expectStatusColour, LAYOUTS, programmerOf, selectFixture, showFader, SMALL_WINDOW, toolsOf, useLayout } from "../layout";
import { afterEmitted, afterEngine, afterFile, afterPicture, afterRequests, fitted, settled } from "../settled";

// OUTPUT-LAMP (FR10 monitoring, A 110): each output line has a green lamp only while the output runs.
// It has no lamp while the output is not found, connects or reconnects, and none while the desk does not know the state (the connection to the engine is lost).
// The desk has no colour without a job: the status line has no cyan and no yellow. The DMX output stays the same.
// OUTPUT-WAIT: Load on the line of an output shows how late the output is, the age of its oldest press and its last gap, while its device takes no frame and after it takes frames again.
// REPLUG-ALWAYS: the desk looks again and again for a DMX USB Pro that does not answer it, so the output comes back when the cable is right.
// REPLUG-FRESH: the first frame that a DMX USB Pro gets after its return is the newest one, not a frame from before the unplug.
// FAULT-LINE (owner, 2026-12-22): while an output has a fault, or the desk has no engine, one line names it in each layout, also in the layout 8 of the operator and in Arrange. A new output that is not found before its first frame, or that connects, is no fault.
// No control moves when the line comes or goes: the operator can have a finger on a button. A press on the line shows the layout Outputs.
// The garage rig sends only the Mover at rest: 5 at 1/21. With the Mover at full intensity it sends 255 at 1/6 and at 1/14. Cue stack 1 is the UV wash at full: 255 at 1/27.
const AT_REST = { first: 1, full: true, spot: 0, wash: 0, at21: 5, lit: 1 };
const AT_FULL = { first: 1, full: true, spot: 255, wash: 255, at21: 5, lit: 3 };
const UV = 27;
/** The time between two tries of the page to connect again (`ui/src/engine.ts`). */
const RETRY_MS = 1000;
/** Each layout of the desk: Song, Engine and the layout 8 of the operator too. */
const DESK_LAYOUTS = [...LAYOUTS, "Song", "Engine", "8"];

/** The channels of a frame from address 1 of universe `first`: the Mover channels at 1/6 and 1/14, the colour macro at 1/21, and the number of channels that are not 0. */
const levelsOf = (bytes: number[], first = 1) => ({ first, full: bytes.length >= 512, spot: bytes[5], wash: bytes[13], at21: bytes[20], lit: bytes.filter((value) => value !== 0).length });

/** The debug mode of the output `output` (Q50): the channels of universe 1 that it sent. */
async function levels(engine: string, output: number) {
  const { universes: [[first]], bytes } = await sent(engine, output);
  return levelsOf(bytes, first);
}

/** The operator selects the kind of output in output setup, types its address when it has one, and adds it on the selected universe. */
async function addOutput(page: Page, kind: "DDP" | "DMX USB Pro", address?: string, first = 1) {
  const setup = page.getByRole("button", { name: "Add output" }).locator("..");
  await setup.getByRole("radio", { name: kind, exact: true }).click();
  if (address !== undefined) await setup.getByLabel("IP address", { exact: true }).fill(address);
  await setup.getByLabel("First universe", { exact: true }).fill(String(first));
  await setup.getByRole("button", { name: "Add output" }).click();
}

/** The place over the lower edge of the fault line, as wide as the line and as high as a button. `wrong` has each point of it that takes the press of another part than the control that is there, or than the line where no control is. `free` is the highest point with no control. */
const pressPlaceOf = (fault: Locator) =>
  fault.evaluate((line) => {
    const { left, right, bottom } = line.getBoundingClientRect();
    const height = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--target"));
    const controls = [...document.querySelectorAll('[data-testid="tools"] button, [data-testid="bar"] :is(button, [role="slider"])')].filter((control) => control.checkVisibility());
    const wrong = new Set<string>();
    const free: Array<{ x: number; y: number }> = [];
    for (let y = bottom - height + 1; y < bottom; y += 2)
      for (let x = left + 1; x < right; x += 2) {
        /** The point is in the box of the control, and `by` px away from its edge. */
        const isIn = (each: Element, by: number) => {
          const at = each.getBoundingClientRect();
          return x > at.left + by && x < at.right - by && y > at.top + by && y < at.bottom - by;
        };
        const control = controls.find((each) => isIn(each, 1));
        // On the edge of a control the pixels of the screen decide, and not the box.
        if (!control && controls.some((each) => isIn(each, -1))) continue;
        if (!control) free.push({ x, y });
        const hit = document.elementFromPoint(x, y);
        if (hit && (control ?? line).contains(hit)) continue;
        wrong.add(control ? `${control.textContent} is under another part` : `${Math.round(bottom - y)}px over the lower edge of the line, ${hit?.closest("[data-testid]")?.getAttribute("data-testid") ?? "nothing"} takes the press`);
      }
    return { wrong: [...wrong], free: free[0] };
  });

test("add a DDP output and a DMX USB Pro: only a line that runs has a green lamp, and the DMX output is the same; unplug the DMX USB Pro and its lamp goes; when the connection to the engine is lost no line has a lamp, and the lamp of the DDP output comes back with the connection; Load shows how late the DMX USB Pro is and the age of its oldest press until it is plugged in again, and then its gap; an adapter that does not answer is looked for again, and the first frame after the return has the last press; one line names each output with a fault in each layout, and no control moves when it comes or goes", { tag: ["@SMALL-REST", "@OUTPUT-LAMP", "@OUTPUT-WAIT", "@OUTPUT-MODEL", "@REPLUG-FRESH", "@REPLUG-ALWAYS", "@DESK-STATUS", "@FAULT-LINE", "@OUTPUT-REMOVE", "@UI-FRAME"] }, async ({ page, engine: ENGINE, adapters, clock, clockMode, show }) => {
  const udp = createSocket("udp4");
  // The channels of each frame that the DDP device got: the bytes after the 10 bytes of the DDP header.
  const onWire: number[][] = [];
  udp.on("message", (packet) => onWire.push([...packet.subarray(10)]));
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const to = `127.0.0.1:${udp.address().port}`;
  const added: number[] = [];
  const widgets: Widget[] = [];
  // The window reaches the engine through a pipe. While `cut` is true the pipe takes no new connection, and `lose()` ends each connection that it has.
  let cut = false;
  let refused = 0;
  const pipes = new Set<Socket>();
  const [host, port] = ENGINE.split(":");
  const pipe = createServer((window) => {
    if (cut) {
      refused += 1;
      return window.destroy();
    }
    const engine = connect(Number(port), host);
    for (const end of [window, engine]) {
      pipes.add(end);
      end.on("error", () => end.destroy());
      end.on("close", () => pipes.delete(end));
    }
    window.pipe(engine);
    engine.pipe(window);
  });
  await new Promise<void>((listening) => pipe.listen(0, "127.0.0.1", listening));
  const lose = () => pipes.forEach((end) => end.destroy());
  try {
    await page.goto(`/?engine=ws://127.0.0.1:${(pipe.address() as AddressInfo).port}/api`);
    const status = page.getByTestId("status");
    await expect(status).toHaveText("connected");
    await expectStatusColour(status, "neutral", "connected");

    // The operator records Cue stack 1, stops it, and adds the layout 8.
    await record(page, show, "UV wash", 100, 1);
    await toggle(page, 1, false);
    await barOf(page).getByRole("button", { name: "+", exact: true }).click();
    const own = barOf(page).getByRole("button", { name: "8", exact: true });
    await expect(own).toHaveAttribute("aria-pressed", "true");
    const fault = page.getByTestId("fault-line");

    await useLayout(page, "Outputs");
    const lines = page.getByTestId("outputs").getByRole("listitem");

    // A DDP output. A new output is not found until its first frame, connecting after that frame, and running after the next one.
    // The real-time clock gives these states in a few milliseconds, so only the virtual clock stops at them.
    await addOutput(page, "DDP", to);
    const ddp = lines.filter({ hasText: `DDP to ${to}` });
    await expect(ddp).toHaveCount(1);
    if (clockMode === "virtual") {
      await expect(ddp).toContainText(`DDP to ${to}, not found`);
      await expectLamp(ddp, false, "a DDP output that is not found");
      await expect(fault, "a new output has no fault before its first frame").toHaveCount(0);
      await clock.advance(await framePeriod(ENGINE));
      await expect(ddp).toContainText(`DDP to ${to}, connecting`);
      await expectLamp(ddp, false, "a DDP output that connects");
      await expect(fault, "a new output that connects has no fault").toHaveCount(0);
    }
    await clock.advance(await framePeriod(ENGINE));
    await expect(ddp).toContainText(/, running, \d+ a second/);
    await expectLamp(ddp, true, "a DDP output that runs");

    // The debug mode of the DDP output: 5 at 1/21 and 0 on each other channel of universe 1, as before the lamp.
    await ddp.getByRole("button", { name: "Debug" }).click();
    const ddpDebug = ddp.locator('[data-testid^="debug-"]');
    await expect(ddpDebug).toHaveCount(1);
    const ddpOutput = Number((await ddpDebug.getAttribute("data-testid"))?.slice("debug-".length));
    expect(Number.isInteger(ddpOutput) && ddpOutput >= 1).toBe(true);
    added.push(ddpOutput);
    await afterEngine(() => levels(ENGINE, ddpOutput)).toEqual(AT_REST);
    await expectLamp(ddp, true, "a DDP output that runs, with its debug mode on");

    // A DMX USB Pro: not found, connecting, running, as the DDP output.
    const widget = await plugWidget(adapters, "EN000001");
    widgets.push(widget);
    const setup = page.getByRole("button", { name: "Add output" }).locator("..");
    await expect(setup.getByRole("radio", { name: "DMX USB Pro", exact: true })).toHaveCount(1);
    await addOutput(page, "DMX USB Pro");
    const usb = lines.filter({ hasText: /^DMX USB Pro,/ });
    await expect(usb).toHaveCount(1);
    if (clockMode === "virtual") {
      await expect(usb).toContainText("DMX USB Pro, not found");
      await expectLamp(usb, false, "a DMX USB Pro that is not found");
      await clock.advance(await framePeriod(ENGINE));
      await expect(usb).toContainText("DMX USB Pro, connecting");
      await expectLamp(usb, false, "a DMX USB Pro that connects");
    }
    await clock.advance(await framePeriod(ENGINE));
    await expect(usb).toContainText("DMX USB Pro, running, 44 a second");
    await expectLamp(usb, true, "a DMX USB Pro that runs");
    await usb.getByRole("button", { name: "Debug" }).click();
    const usbDebug = usb.locator('[data-testid^="debug-"]');
    await expect(usbDebug).toHaveCount(1);
    const usbOutput = Number((await usbDebug.getAttribute("data-testid"))?.slice("debug-".length));
    expect(Number.isInteger(usbOutput) && usbOutput >= 1 && usbOutput !== ddpOutput).toBe(true);
    added.push(usbOutput);
    await afterEngine(() => levels(ENGINE, usbOutput)).toEqual(AT_REST);

    // The operator sets the intensity of the Mover to full. Both outputs that run send 255 at 1/6 and 1/14, and each line keeps its lamp.
    await useLayout(page, "Programmer");
    const programmer = programmerOf(page);
    await selectFixture(programmer.getByRole("button", { name: "Mover", exact: true }));
    await showFader(programmer.page(), "Intensity");
    const intensity = programmer.getByRole("slider", { name: "Intensity" });
    await intensity.focus();
    await intensity.press("End");
    await expect(intensity).toHaveAttribute("aria-valuenow", "100");
    await clock.advance(await framePeriod(ENGINE));
    await afterEngine(() => levels(ENGINE, ddpOutput)).toEqual(AT_FULL);
    await afterEngine(() => levels(ENGINE, usbOutput)).toEqual(AT_FULL);
    await useLayout(page, "Outputs");
    await expectLamp(ddp, true, "the DDP output at full intensity");
    await expectLamp(usb, true, "the DMX USB Pro at full intensity");

    /** The wait of each output as the engine reports it, after the next reading of Load. The line of each output shows the same. */
    const waits = async () => {
      await page.clock.runFor(1000);
      await settled(page);
      const rows = await outputLoad(ENGINE);
      const waitOf = (output: number) => rows.find((row) => row.output === output)!.wait;
      const read = { ddp: waitOf(ddpOutput), usb: waitOf(usbOutput) };
      await expectWait(ddp, read.ddp);
      await expectWait(usb, read.usb);
      return read;
    };
    const onTime: Wait = { overdue: { secs: 0, nanos: 0 }, press: null, last_gap: null };
    if (clockMode === "virtual") expect(await waits(), "both devices took each frame").toEqual({ ddp: onTime, usb: onTime });

    // Both outputs run, so the desk has no fault line. The test keeps the place of each control of each layout in the window of the test and in a small window, and of the finger of the operator on Cue stack 1.
    // The views of the layout Outputs tell the state of each output and which adapters are found, so their words and choices change with the fault. There the test keeps the bar and the tools. The view Engine has one card for each fault, so the test keeps each control there but the cards. A part of its picture keeps its place and its name, and says what it does under the name. The timeline gets one row more for each part with a finding, so its lower edge can move: no control is below it.
    /** The boxes of Debug and Remove output of each line, and of Add output, in the layout Outputs at 3 widths of the window. Each line shows the state of its output. */
    const outputPlaces = async (ddpState: string, usbState: string) => {
      for (const [line, state] of [[ddp, ddpState], [usb, usbState]] as const) await expect(line).toContainText(state, { useInnerText: true });
      const now = page.viewportSize()!;
      const controls = [...[ddp, usb].flatMap((line) => ["Debug", "Remove output"].map((name) => line.getByRole("button", { name, exact: true }))), page.getByRole("button", { name: "Add output" })];
      const found: Record<string, Awaited<ReturnType<typeof boxOf>>[]> = {};
      for (const width of [640, 800, 1280]) {
        await page.setViewportSize({ width, height: now.height });
        await fitted(page);
        found[`${width} wide`] = await Promise.all(controls.map(boxOf));
      }
      await page.setViewportSize(now);
      await fitted(page);
      return found;
    };
    const kept = await outputPlaces("running", "running");

    const showIn = async (layout: string) => {
      const button = barOf(page).getByRole("button", { name: layout, exact: true });
      await button.click();
      await expect(button).toHaveAttribute("aria-pressed", "true");
      // The view Engine has its parts with the first answer of the engine. With no engine it keeps its last answer, and no question has an answer.
      if (!cut) await settled(page);
    };
    const places = async () => {
      const now = page.viewportSize()!;
      const found: Record<string, string[]> = {};
      for (const layout of DESK_LAYOUTS) {
        await showIn(layout);
        const parts = ["bar", "tools", ...(layout === "Outputs" ? [] : ["layout"])];
        for (const size of [SMALL_WINDOW, now]) {
          await page.setViewportSize(size);
          await fitted(page);
          found[`${layout}, ${size.width} wide`] = await page.locator(parts.map((part) => `[data-testid="${part}"]`).join(", ")).locator('button, input, select, [role="slider"]').evaluateAll((controls) =>
            controls
              .filter((control) => control.checkVisibility() && !control.closest('[aria-label="Findings"]'))
              .map((control) => {
                const part = control.closest('[aria-label="Graph"]') === null ? null : control.querySelector("b");
                const { left, top, right, bottom } = control.getBoundingClientRect();
                const timeline = control.matches('[role="slider"][aria-label="Time"]');
                return `${control.getAttribute("aria-label") ?? (part ?? control).textContent}: ${[left, top, right, ...(timeline ? [] : [bottom])].join(", ")}`;
              }),
          );
        }
      }
      await useLayout(page, "Show");
      return found;
    };
    await expect(fault, "no fault line while both outputs run").toHaveCount(0);
    const still = await places();
    const finger = await boxOf(stack(page, 1));

    // The operator unplugs the DMX USB Pro. The engine sees it at a frame: its output reconnects and its line loses the lamp. The DDP output runs on, with its lamp.
    // A fake adapter that is gone fails each advance of the virtual clock, so the engine time moves with presses only: each press of the operator runs one engine frame.
    // The engine runs a frame when the DDP output (60 a second) or the DMX USB Pro (44 a second) is due. One period of the DMX USB Pro has at most 2 frames of the DDP output,
    // so at least 1 of 3 engine frames in a row is a frame of the DMX USB Pro. Its first frame after the unplug finds the port lost, its next frame fails,
    // and the engine frame after that has the status: at most 7 engine frames. So the operator moves the intensity down and up 4 times: 8 presses, and the intensity stays at full.
    // One period of the DDP output has at most 1 frame of the DMX USB Pro, so of 2 engine frames in a row, at least 1 is a frame of the DDP output.
    // So the operator then presses End: the intensity stays at full, and the DDP output sends it in one of the last 2 engine frames.
    await widget.unplug();
    await useLayout(page, "Programmer");
    // The event "a picture of the engine shows that the DMX USB Pro reconnects" starts before the presses, so no picture is lost.
    const reconnecting = afterPicture(ENGINE, ({ state }) => JSON.stringify(state.outputs[usbOutput - 1]?.status), "the status of the DMX USB Pro after the unplug").toContain("Reconnecting");
    for (let round = 0; round < 4; round += 1) {
      await intensity.press("PageDown");
      await intensity.press("PageUp");
    }
    await intensity.press("End");
    await reconnecting;
    await expect(intensity).toHaveAttribute("aria-valuenow", "100");
    await afterEngine(() => levels(ENGINE, ddpOutput)).toEqual(AT_FULL);
    await useLayout(page, "Outputs");
    await expect(usb).toContainText("DMX USB Pro, reconnecting");
    await expectLamp(usb, false, "a DMX USB Pro that reconnects");
    await expectLamp(ddp, true, "the DDP output next to a DMX USB Pro that reconnects");
    expect.soft(await outputPlaces("running", "reconnecting"), "no control of Outputs moves while the DMX USB Pro reconnects").toEqual(kept);

    // One line names the DMX USB Pro and its state in each layout of the desk, in the layout 8 of the operator and in Arrange. It has the red of a refusal. No control moved. A press on the line shows Outputs.
    const reconnects = "DMX USB Pro, reconnecting";
    const expectFault = async (words: string, where: string) => {
      await expect(fault, `the fault line ${where}`).toHaveText(words);
      await expect(fault, `the fault line ${where}`).toBeInViewport({ ratio: 1 });
    };
    const expectFaultIn = async (layouts: readonly string[], words: string, state = "") => {
      for (const layout of layouts) {
        await showIn(layout);
        await expectFault(words, `in the layout ${layout}${state}`);
      }
    };
    const arrange = toolsOf(page).getByRole("button", { name: "Arrange", exact: true });
    const setArrange = async (on: boolean) => {
      await arrange.click();
      await expect(arrange).toHaveAttribute("aria-pressed", String(on));
    };
    // UI-FRAME: the press place of the line goes up from its lower edge and is as high as a button. It covers no button: a press on a control of the line under the bar is a press on this control. The operator presses the highest free place.
    const pressFault = async () => {
      const now = page.viewportSize()!;
      for (const size of [SMALL_WINDOW, now]) {
        await page.setViewportSize(size);
        await fitted(page);
        expect.soft((await pressPlaceOf(fault)).wrong, `the press place of the fault line at ${size.width} x ${size.height}`).toEqual([]);
      }
      const { free } = await pressPlaceOf(fault);
      await page.mouse.click(free.x, free.y);
      await expect(barOf(page).getByRole("button", { name: "Outputs", exact: true })).toHaveAttribute("aria-pressed", "true");
    };
    for (const layout of LAYOUTS) {
      await useLayout(page, layout);
      await expectFault(reconnects, `in ${layout}`);
    }
    await expectFaultIn(["Song", "Engine", "8"], reconnects);
    await setArrange(true);
    await expectFault(reconnects, "in Arrange");
    await setArrange(false);
    expect(await places(), "no control moves when the fault line comes").toEqual(still);
    await expectGreen(fault, false, "the fault line", true);
    await pressFault();
    await expect(usb).toBeInViewport();

    // The connection to the engine is lost. The desk shows the last state of each output, and no line says that its output runs: no line has a lamp.
    const loseEngine = async () => {
      cut = true;
      lose();
      await expect(status).toHaveText("disconnected");
      await expectStatusColour(status, "red", "disconnected");
    };
    // The window tries again after its retry time. That is a timer of the browser, so only the browser clock moves: a fake adapter that is gone fails each advance of the engine time.
    const connectAgain = async () => {
      cut = false;
      if (clockMode === "virtual") await page.clock.runFor(RETRY_MS);
      await expect(status).toHaveText("connected");
      await expectStatusColour(status, "neutral", "connected again");
    };
    await loseEngine();
    for (const [line, name] of [[ddp, "DDP output"], [usb, "DMX USB Pro"]] as const) {
      await expect(line).toContainText("state not known");
      await expectLamp(line, false, `the ${name} when the connection is lost`);
    }
    expect.soft(await outputPlaces("state not known", "state not known"), "no control of Outputs moves while the state is not known").toEqual(kept);
    // The state of the outputs is not known, so the fault line names only the engine. The page tries to connect again and finds no engine: the line stays, and it does not blink.
    await expectFault("Engine not connected", "with no engine");
    if (clockMode === "virtual") {
      await fault.evaluate((line) => void (line.dataset.kept = "true"));
      await page.clock.runFor(RETRY_MS);
      await afterEmitted(pipe, "connection", () => refused, "the page tries to connect again").toBeGreaterThan(0);
      await expect(status).toHaveText("disconnected");
      await expectFault("Engine not connected", "after a try with no engine");
      await expect(fault, "the fault line stays while the page tries again").toHaveAttribute("data-kept", "true");
    }
    // The layout buttons need no engine: the line shows in each layout, and no control moved.
    await expectFaultIn(DESK_LAYOUTS, "Engine not connected", " with no engine");
    // UI-BASE: each control is off, and its text can still be read: in Programmer, the Mover is on and its button has the intensity.
    for (const layout of LAYOUTS) await useLayout(page, layout);
    expect(await places(), "no control moves when the engine goes").toEqual(still);
    await pressFault();

    // The window connects again. The DDP output runs, so its lamp comes back. The DMX USB Pro still reconnects: no lamp.
    await connectAgain();
    await expect(ddp).toContainText(/, running, \d+ a second/);
    await expect(usb).toContainText("DMX USB Pro, reconnecting");
    await expectLamp(ddp, true, "the DDP output after the connection comes back");
    await expectLamp(usb, false, "the DMX USB Pro that reconnects, after the connection comes back");
    await expectFault(reconnects, "after the connection comes back");

    // The operator uses Arrange, and the connection is lost and comes back one more time: no control moves.
    await setArrange(true);
    const arranged = await places();
    await loseEngine();
    await expectFault("Engine not connected", "in Arrange with no engine");
    expect(await places(), "no control moves in Arrange when the engine goes").toEqual(arranged);
    await connectAgain();
    await setArrange(false);
    await expectFault(reconnects, "after the connection comes back again");
    expect(await places(), "no control moves when the engine comes back").toEqual(still);
    await useLayout(page, "Outputs");

    if (clockMode === "virtual") {
      // The DMX USB Pro takes no frame. Its line shows how late it is and the age of its oldest press: a press that came after the unplug.
      const { usb: late } = await waits();
      expect(nsOf(late.overdue)).toBeGreaterThan(nsOf(onTime.overdue));
      expect(late.press).not.toBeNull();
      expect(late.last_gap, "the gap has no end yet").toBeNull();

      // `clock.advance` moves the engine time by one frame period, then it fails, because the unplugged widget got no frame. The DDP device gets its frames: `goOn` gives the channels of the last one.
      const period = await framePeriod(ENGINE);
      const goOn = async () => {
        const before = onWire.length;
        await expect(clock.advance(period)).rejects.toThrow(`output ${usbOutput} (DMX USB Pro EN000001, not plugged) got 0 of `);
        await afterEmitted(udp, "message", () => onWire.length, "the DDP device gets frames while the DMX USB Pro is unplugged").toBeGreaterThan(before);
        return levelsOf(onWire.at(-1)!);
      };

      // Time goes on with no press: both times grow by that time, and the DDP output is not late.
      expect(await goOn()).toEqual(AT_FULL);
      const later = await waits();
      expect(nsOf(later.usb.overdue) - nsOf(late.overdue)).toBe(period * 1e6);
      expect(nsOf(later.usb.press!) - nsOf(late.press!)).toBe(period * 1e6);
      expect(later.ddp).toEqual(onTime);

      // The operator presses Cue stack 1 at its place from before the unplug: it starts, and the DDP device gets the UV wash at full. A second press there stops it.
      await useLayout(page, "Show");
      expect(onWire.at(-1)![UV - 1], "the UV wash before the press").toBe(0);
      for (const on of [true, false]) {
        await page.mouse.click(finger.x + finger.width / 2, finger.y + finger.height / 2);
        await expect(stack(page, 1)).toHaveAttribute("aria-pressed", String(on));
        expect(await goOn(), "the DDP device keeps the Mover").toEqual({ ...AT_FULL, lit: AT_FULL.lit + Number(on) });
        expect(onWire.at(-1)![UV - 1], `the UV wash after the press that ${on ? "starts" : "stops"} Cue stack 1`).toBe(on ? 255 : 0);
      }

      // The show has a second DMX USB Pro that was never plugged in. After its first frame fails, the line names both outputs, in the order of their numbers.
      expect(await send(ENGINE, { SetOutput: { output: usbOutput + 1, kind: { DmxUsbPro: { adapter: 2 } }, universes: [1], rate: null } })).toBe("Accepted");
      for (const frame of ["first", "second"]) expect(await goOn(), `the DDP device keeps its values, ${frame} frame`).toEqual(AT_FULL);
      await settled(page);
      await expectFault(`${reconnects} · DMX USB Pro 2, not found`, "with two faults");

      // The operator removes the second DMX USB Pro with 2 presses. The line names one output again, and the DDP device keeps its values.
      await useLayout(page, "Outputs");
      const never = lines.filter({ hasText: /^DMX USB Pro 2,/ });
      await never.getByRole("button", { name: "Remove output", exact: true }).click();
      await never.getByRole("button", { name: "Press again to remove DMX USB Pro 2", exact: true }).click();
      await expect(never).toHaveCount(0);
      await expectFault(reconnects, "after Remove output");
      expect(await goOn(), "the DDP device keeps its values after Remove output").toEqual(AT_FULL);

      // The operator sets the intensity to 0. The DDP device gets it. The oldest press of the DMX USB Pro stays the same press, so its age grows with the late time.
      await useLayout(page, "Programmer");
      await intensity.press("Home");
      await expect(intensity).toHaveAttribute("aria-valuenow", "0");
      expect(await goOn(), "the DDP device gets the press while the DMX USB Pro is unplugged").toEqual(AT_REST);
      await useLayout(page, "Outputs");
      const last = await waits();
      expect(nsOf(last.usb.overdue)).toBeGreaterThan(nsOf(later.usb.overdue));
      expect(nsOf(last.usb.press!) - nsOf(later.usb.press!)).toBe(nsOf(last.usb.overdue) - nsOf(later.usb.overdue));
      expect(last.usb.last_gap).toBeNull();
      expect(last.ddp).toEqual(onTime);

      // The operator plugs the DMX USB Pro in with a bad cable: the adapter does not answer the question for its settings (label 3), and no error tells the desk.
      // The desk asks at most 2 times each time that it opens the adapter, so question 3 shows that it opened the adapter again.
      // The engine time stands still until the DMX USB Pro is back: no press and no advance.
      const loose = await plugWidget(adapters, "EN000001", { answers: false });
      widgets.push(loose);
      await afterEmitted(loose.messages, "message", () => loose.count(3), "the desk opens an adapter that does not answer again").toBeGreaterThan(2);
      await loose.unplug();
      expect(loose.count(6), "an adapter that does not answer gets no frame").toBe(0);

      // The operator plugs the DMX USB Pro in with a good cable. The desk finds it and asks for its settings: the event that ends the wait.
      const back = await plugWidget(adapters, "EN000001");
      widgets.push(back);
      await afterEmitted(back.messages, "message", () => back.count(3), "the desk opens the adapter that is plugged in again").toBeGreaterThan(0);
      // The widget takes frames again. The status of a frame is in the picture of the next one, so the time goes on by 2 periods.
      await clock.advance(period);
      await clock.advance(period);
      await expect(usb).toContainText("DMX USB Pro, running, 44 a second");
      await expectLamp(usb, true, "the DMX USB Pro that is plugged in again");
      await afterEmitted(back.messages, "message", () => back.count(6), "the DMX USB Pro gets frames again").toBeGreaterThan(0);
      expect(levelsOf(back.first(6)!.slice(1)), "the first frame after the DMX USB Pro is plugged in again has the last press").toEqual(AT_REST);
      expect(levelsOf(back.last(6)!.slice(1)), "the DMX USB Pro gets the press after it is plugged in again").toEqual(AT_REST);
      // No output is late and no press waits. The line keeps the gap: it is longer than the last late time, with each whole period in it.
      const { ddp: other, usb: returned } = await waits();
      expect(other).toEqual(onTime);
      expect(returned).toEqual({ ...onTime, last_gap: { duration: expect.anything(), missed: expect.any(Number) } });
      expect(nsOf(returned.last_gap!.duration)).toBeGreaterThan(nsOf(last.usb.overdue));
      const usbPeriod = Math.floor(1e9 / Number((await query(ENGINE)).state.outputs[usbOutput - 1]!.rate));
      expect(returned.last_gap!.missed).toBe(Math.floor(nsOf(returned.last_gap!.duration) / usbPeriod));

      // Both outputs run again: the fault line goes, and no control moved.
      await expect(fault, "no fault line after the DMX USB Pro is plugged in again").toHaveCount(0);
      expect.soft(await outputPlaces("running", "running"), "no control of Outputs moves when both outputs run again").toEqual(kept);
      expect(await places(), "no control moves when the fault line goes").toEqual(still);
    }
  } finally {
    for (const output of added) await send(ENGINE, { RemoveOutput: { output } });
    await Promise.all(widgets.map((each) => each.unplug()));
    lose();
    await new Promise((closed) => pipe.close(closed));
    udp.close();
  }
});

// The status line (OUTPUT-LAMP, A 110): connected and connecting have no cyan and no yellow. Red stays for the states with no engine.
const stopNothing = async () => {};
const states: Array<{ status: string; colour: "neutral" | "red"; open: (engine: string) => Promise<{ url: string; stop: () => Promise<void> }> }> = [
  { status: "connected", colour: "neutral", open: async (engine) => ({ url: `ws://${engine}/api`, stop: stopNothing }) },
  { status: "disconnected", colour: "red", open: async () => ({ url: "ws://127.0.0.1:9/api", stop: stopNothing }) },
  { status: "no address", colour: "red", open: async () => ({ url: "http://127.0.0.1", stop: stopNothing }) },
  {
    // A server that takes the connection and never answers the handshake: the window stays at connecting.
    status: "connecting",
    colour: "neutral",
    open: async () => {
      const sockets: Socket[] = [];
      const stalled = createServer((socket) => sockets.push(socket));
      await new Promise<void>((listening) => stalled.listen(0, "127.0.0.1", listening));
      const address = stalled.address();
      return {
        url: `ws://127.0.0.1:${typeof address === "object" && address ? address.port : 0}/api`,
        stop: async () => {
          for (const socket of sockets) socket.destroy();
          await new Promise((closed) => stalled.close(closed));
        },
      };
    },
  },
];

for (const { status, colour, open } of states) {
  test(`the status line shows ${status} ${colour === "red" ? "in red" : "with no cyan and no yellow"}`, { tag: ["@OUTPUT-LAMP"] }, async ({ page, engine }) => {
    const { url, stop } = await open(engine);
    try {
      await page.goto(`/?engine=${url}`);
      await expect(page.getByTestId("status")).toHaveText(status);
      await expectStatusColour(page.getByTestId("status"), colour, status);
    } finally {
      await stop();
    }
  });
}

// Delay delivery to the desk, not the engine. Keep the real answer and the connection
// that got it. The browser still sees the reply, so settled can check the other requests.
type LoadProbe = { requests: number; hold: boolean; held: Array<() => void>; disconnect?: () => void };
type DeskWindow = Window & { probe: LoadProbe };

async function observeLoad(page: Page) {
  await page.addInitScript(() => {
    const probe: LoadProbe = { requests: 0, hold: false, held: [] };
    Object.assign(window, { probe });
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (data) {
      if (data === '"Load"') {
        probe.requests++;
        probe.disconnect = () => this.close();
        if (probe.hold) {
          const receive = this.onmessage;
          // Answers are ordered on this connection. Keep later answers with Load,
          // but pass subscription messages through while the answer waits.
          const queue: MessageEvent[] = [];
          const forward = (event: MessageEvent) => {
            const reply = JSON.parse(event.data);
            if (reply?.Load) {
              probe.held.push(() => {
                if (this.onmessage !== forward) return;
                this.onmessage = receive;
                for (const answer of queue) receive?.call(this, answer);
              });
            }
            if (reply?.Load || (queue.length && !reply?.Picture && !reply?.Changed && !reply?.Health)) queue.push(event);
            else receive?.call(this, event);
          };
          this.onmessage = forward;
        }
      }
      send.call(this, data);
    };
  });
  return {
    count: () => page.evaluate(() => (window as unknown as DeskWindow).probe.requests),
    hold: () => page.evaluate(() => { (window as unknown as DeskWindow).probe.hold = true; }),
    held: () => page.evaluate(() => (window as unknown as DeskWindow).probe.held.length),
    disconnect: () => page.evaluate(() => (window as unknown as DeskWindow).probe.disconnect!()),
    deliver: () => page.evaluate(() => (window as unknown as DeskWindow).probe.held.shift()!()),
  };
}

async function outputLoad(engine: string) {
  const reply = await request(engine, "Load");
  if (typeof reply === "string" || !("Load" in reply)) throw Error(`Load: ${JSON.stringify(reply)}`);
  const http = await fetch(`http://${engine}/load`);
  expect(http.status).toBe(200);
  expect(await http.json()).toEqual(reply);
  return reply.Load.outputs;
}

type Wait = Awaited<ReturnType<typeof outputLoad>>[number]["wait"];

const nsOf = ({ secs, nanos }: Wait["overdue"]) => secs * 1e9 + nanos;

/** Load on the line of an output shows the wait that the engine reports. */
async function expectWait(line: Locator, { overdue, press, last_gap: gap }: Wait) {
  const text = await line.getByRole("group", { name: "Load", exact: true }).innerText();
  shownMs(text, "Output late", nsOf(overdue) / 1e6);
  if (press === null) expect(text).toContain("Oldest press: none");
  else shownMs(text, "Oldest press", nsOf(press) / 1e6);
  if (gap === null) return expect(text).toContain("Last gap: none");
  shownMs(text, "Last gap", nsOf(gap.duration) / 1e6);
  expect(text).toContain(`(${gap.missed} ${gap.missed === 1 ? "period" : "periods"} missed)`);
}

// Read the time at the precision that the desk shows, in operator units.
function shownMs(text: string, name: string, ms: number) {
  const value = new RegExp(`\\b${name}[^\\d]*?(\\d+(?:\\.\\d+)?)\\s*ms\\b`, "i").exec(text)?.[1];
  expect(value, `${name} in ms: ${text}`).toBeDefined();
  expect(Number(value)).toBe(Number(ms.toFixed(value!.split(".")[1]?.length ?? 0)));
}

test.describe("Output Load with the engine clock held between frames", () => {
  // Add output has no rate control. The garage show opens with a slower DDP output.
  // Its number is not its place in the list. The operator adds the other DDP output.
  const second = 12;
  test.use({
    clockMode: "virtual",
    show: async ({ show, network }, use) => {
      const device = await network.plug("LED Matrix line 1 at 30");
      const rig = JSON.parse(readFileSync(show, "utf8"));
      rig.outputs = [{ id: second, kind: { Ddp: { address: device.address, color: "Rgbw" } }, rate: "30", universes: [2] }];
      writeFileSync(show, JSON.stringify(rig));
      await use(show);
    },
  });

  test("Pause holds the Playhead. Outputs shows the press until each device takes Red on LED Matrix line 1, and then how long this press took. A lost Load answer does not stop DMX or supply a new reading after reconnection", { tag: ["@OUTPUT-WAIT", "@REAL-DELAY"] }, async ({ page, engine, network, frames, clock }) => {
    const probe = await observeLoad(page);
    const strip = await network.plug("LED Matrix line 1");
    const [slowDevice] = network.names();
    const other = () => frames().filter((frame) => frame.device === slowDevice).at(-1)?.channels;
    // The browser has no desktop folder picker. Use the same folder as the Song list test.
    const folder = await fetch(`http://${engine}/test/add-folder`, { method: "POST", body: `${process.cwd()}/.music` });
    expect(folder.ok).toBe(true);
    await page.goto(`/?engine=ws://${engine}/api`);
    const status = page.getByTestId("status");
    await expect(status).toHaveText("connected");
    await barOf(page).getByRole("button", { name: "Song", exact: true }).click();
    await page.getByRole("region", { name: "Song list" }).getByRole("listitem").first().click();
    const song = page.getByLabel("Open song", { exact: true });
    const play = song.getByRole("button", { name: "Play", exact: true });
    await play.click();
    await expect(play).toHaveAttribute("aria-pressed", "true");
    await song.getByRole("button", { name: "Pause", exact: true }).click();
    await expect(play).toHaveAttribute("aria-pressed", "false");
    const paused = await query(engine);
    expect(paused.load.playhead).not.toBeNull();

    await useLayout(page, "Outputs");
    await addOutput(page, "DDP", strip.address, 2);
    const lines = page.getByTestId("outputs").getByRole("listitem");
    const ddp = lines.filter({ hasText: strip.address });
    const slower = lines.filter({ hasText: slowDevice.slice("ddp ".length) });
    await expect(ddp).toHaveCount(1);
    await expect(slower).toHaveCount(1);
    for (const line of [ddp, slower]) await line.getByRole("button", { name: "Debug" }).click();
    await settled(page);
    // Both devices took their frames at the new attachment. The next frame serves the faster device alone.
    const admitted = await clock.now();
    const periods = (await query(engine)).state.outputs.filter((out) => out !== null).map((out) => Math.floor(1e9 / Number(out.rate)));
    const [fast, slow] = periods;
    const between = Math.floor((slow - fast) / 2e6);
    expect(between).toBeGreaterThan(0);
    const dark = Array<number>(512).fill(0);
    const red = dark.map((_, at) => at < 80 * 4 && at % 4 === 0 ? 255 : 0);
    expect(strip.last()?.channels).toEqual(dark);
    expect(other()).toEqual(dark);
    // Move only the browser clock by the connection retry interval, not the output clock.
    const retry = 1000;
    await page.clock.runFor(retry);
    await settled(page);
    const ddpLoad = ddp.getByRole("group", { name: "Load", exact: true });
    const slowerLoad = slower.getByRole("group", { name: "Load", exact: true });
    const lastPress = async (load: Locator) => /Last press: (.*)$/.exec(await load.innerText())?.[1];
    expect(await lastPress(ddpLoad), "the new output took no press").toBe("none");
    const pressBefore = await lastPress(slowerLoad);
    expect(pressBefore, "Load has the last press of the other output").toBeDefined();

    await useLayout(page, "Programmer");
    const hidden = await probe.count();
    const programmer = programmerOf(page);
    await selectFixture(programmer.getByRole("button", { name: "LED Matrix line 1", exact: true }));
    await showFader(programmer.page(), "Red");
    const fader = programmer.getByRole("slider", { name: "Red", exact: true });
    await fader.press("End");
    await expect(fader).toHaveAttribute("aria-valuenow", "100");
    await settled(page);
    const now = await clock.now();
    expect(Math.round((now - admitted) * 1e6)).toBe(fast);
    expect(strip.last()).toEqual({ type: 0x1b, channels: red });
    expect(other()).toEqual(dark);
    await page.clock.runFor(retry);
    expect(await probe.count(), "no Load request with Outputs hidden").toBe(hidden);
    await useLayout(page, "Outputs");
    await page.clock.runFor(retry);
    await settled(page);
    const pixel = '[data-channel="2/1"]';
    expect(await ddp.locator(pixel).getAttribute("data-value")).toBe("255");
    expect(await slower.locator(pixel).count()).toBe(0);
    const frame = (await query(engine)).state.frame;
    const pending = await outputLoad(engine);
    expect(pending).toMatchObject([
      { output: 1, wait: { overdue: { secs: 0, nanos: 0 }, press: null, last_gap: null } },
      { output: second, wait: { overdue: { secs: 0, nanos: 0 }, press: { secs: 0, nanos: fast }, last_gap: null } },
    ]);
    for (const load of [ddpLoad, slowerLoad]) {
      expect(await load.isVisible()).toBe(true);
      shownMs(await load.innerText(), "Output", 0);
      expect(await load.innerText()).toMatch(/Last gap\s*:?\s*(none|—)/i);
    }
    const accepted = /Press\s*:?\s*(none|—)/i;
    expect(await ddpLoad.innerText()).toMatch(accepted);
    shownMs(await slowerLoad.innerText(), "Press", now - admitted);
    shownMs(await ddpLoad.innerText(), "Last press", now - admitted);
    expect(await lastPress(slowerLoad), "the other output did not take Red").toBe(pressBefore);
    const count = await probe.count();
    await page.clock.runFor(retry);
    await settled(page);
    expect(await probe.count()).toBeGreaterThan(count);
    expect(await outputLoad(engine)).toEqual(pending);
    shownMs(await slowerLoad.innerText(), "Press", now - admitted);

    await clock.advance(between);
    await page.clock.runFor(retry);
    await settled(page);
    expect((await query(engine)).state.frame).toBe(frame);
    const later = await outputLoad(engine);
    expect(later[0]).toEqual(pending[0]);
    expect(later[1]).toMatchObject({ lateness: pending[1].lateness, press: pending[1].press, wait: { press: { secs: 0, nanos: fast + between * 1e6 } } });
    shownMs(await slowerLoad.innerText(), "Press", now - admitted + between);

    // The port stays open but no new observation arrives. Do not start another request.
    const before = await probe.count();
    await probe.hold();
    await page.clock.runFor(retry);
    await afterRequests(probe.held).toBe(1);
    await page.clock.runFor(retry);
    expect(await probe.count() - before).toBe(1);
    expect(await status.innerText()).toMatch(/^connected$/i);
    const unknown = /not known|no (fresh |new )?(reading|measurement)|not available|stopped|out of date/i;
    expect(await slowerLoad.innerText()).toMatch(unknown);

    // The slower device now takes the same red values. The next connection has its own Load request.
    await probe.disconnect();
    await expect(status).toHaveText("disconnected");
    await clock.advance(await framePeriod(engine));
    expect(other()).toEqual(red);
    await page.clock.runFor(retry);
    await expect(status).toHaveText("connected");
    // The page asks for Load when it gets the first picture of the new connection, and "connected" comes before this picture.
    await settled(page);
    await page.clock.runFor(retry);
    await afterRequests(probe.held).toBe(2);
    await probe.deliver(); // The answer for the old connection still has a waiting press.
    expect(await slowerLoad.innerText()).toMatch(unknown);
    await probe.deliver();
    await settled(page);
    expect(await slowerLoad.innerText()).toMatch(accepted);
    expect(await slowerLoad.innerText()).not.toMatch(unknown);
    shownMs(await ddpLoad.innerText(), "Last press", now - admitted);
    shownMs(await slowerLoad.innerText(), "Last press", slow / 1e6);
    expect(await slower.locator(pixel).getAttribute("data-value")).toBe("255");
    const resumed = await outputLoad(engine);
    expect(resumed.map(({ output }) => output)).toEqual([1, second]);
    for (const row of resumed) {
      expect(row).toMatchObject({ wait: { overdue: { secs: 0, nanos: 0 }, press: null, last_gap: null } });
      expect((await sent(engine, row.output)).bytes).toEqual(red);
    }
    const after = await query(engine);
    expect(after.open_song).toEqual(paused.open_song);
    expect(after.load.playhead).toEqual(paused.load.playhead);
  });
});

// SAME-ADAPTER: an output with a DMX USB Pro always uses the same adapter, by its USB serial number. When this adapter is not plugged in, no other adapter gets the values.
test("an output uses only its own DMX USB Pro: with this adapter unplugged, the second adapter gets no frame after Undo and after a new start", { tag: ["@SAME-ADAPTER"] }, async ({ engine, adapters, show, clock, reopen }, testInfo) => {
  const [OUTPUT, FIRST, SECOND] = [5, "EN000001", "EN000002"];
  const GONE = `DMX USB Pro ${FIRST}, not plugged`;
  const other = await plugWidget(adapters, SECOND);
  let own = await plugWidget(adapters, FIRST);
  const set = async (desk: string) => expect(await send(desk, { SetChannel: { channel: { universe: 1, address: 1 }, value: 200 } })).toBe("Accepted");
  const statusOf = async (desk: string) => (await query(desk)).state.outputs[OUTPUT - 1]?.status;
  type Device = { DmxUsbPro?: { adapter: number | string } };
  type Show = { things: { is: { Output?: { device: Device } } }[]; outputs?: { id: number; kind: Device; rate: string; universes: number[] }[] };
  const read = (file: string): Show => JSON.parse(readFileSync(file, "utf8"));
  const adaptersOf = (file: string) => read(file).things.flatMap(({ is }) => (is.Output?.device.DmxUsbPro ? [is.Output.device.DmxUsbPro.adapter] : []));

  expect(await send(engine, { SetOutput: { output: OUTPUT, kind: { DmxUsbPro: { adapter: 1 } }, universes: [1], rate: null } })).toBe("Accepted");
  await set(engine);
  await clock.advance(100);
  expect(own.last(6)?.[1], "the first adapter gets the value").toBe(200);
  await afterFile(show, () => adaptersOf(show), "the show file has the serial number").toEqual([FIRST]);
  const [saved, old] = [testInfo.outputPath("saved.bossylights"), testInfo.outputPath("old.bossylights")];
  copyFileSync(show, saved);
  // An older desk has the outputs in a list of their own, with the number of the adapter.
  const { things, ...rest } = read(show);
  writeFileSync(old, JSON.stringify({ ...rest, things: things.filter(({ is }) => !is.Output), outputs: [{ id: OUTPUT, kind: { DmxUsbPro: { adapter: 1 } }, rate: "44", universes: [1] }] }));

  expect(await send(engine, { RemoveOutput: { output: OUTPUT } })).toBe("Accepted");
  await own.unplug();
  expect(await send(engine, "Undo")).toBe("Accepted");
  await set(engine);
  await clock.advance(100, GONE);
  expect(await statusOf(engine), "after Undo").toBe("NotFound");
  expect(other.count(6), "the second adapter gets no frame after Undo").toBe(0);

  const again = await reopen(saved);
  await set(again.engine);
  await again.clock.advance(100, GONE);
  expect(await statusOf(again.engine), "after a new start").toBe("NotFound");
  expect(other.count(6), "the second adapter gets no frame after a new start").toBe(0);
  own = await plugWidget(adapters, FIRST);
  await afterEmitted(own.messages, "message", () => own.count(3), "the desk opens the adapter that is plugged in again").toBeGreaterThan(0);
  await again.clock.advance(100);
  expect(own.last(6)?.[1], "the first adapter gets the value again").toBe(200);
  expect(other.count(6)).toBe(0);

  const older = await reopen(old);
  await set(older.engine);
  await older.clock.advance(100);
  expect(own.last(6)?.[1], "the show of an older desk uses the first adapter").toBe(200);
  expect(other.count(6)).toBe(0);
  expect(await send(older.engine, { AddOutput: { kind: { DmxUsbPro: { adapter: 2 } }, universes: [2] } })).toBe("Accepted");
  await afterFile(old, () => adaptersOf(old).sort(), "the next save writes the serial numbers").toEqual([FIRST, SECOND]);
});
