import { expect, test } from "../engine";
import type { Page } from "@playwright/test";
import { createSocket } from "node:dgram";
import { connect, createServer, type AddressInfo, type Socket } from "node:net";
import { framePeriod, send, sent } from "../api";
import { plugWidget, type Widget } from "../widget";
import { expectLamp, expectStatusColour, useLayout } from "../layout";
import { afterEngine, afterPicture } from "../settled";

// OUTPUT-LAMP (FR10 monitoring, A 110): each output line has a green lamp only while the output runs.
// It has no lamp while the output is not found, connects or reconnects, and none while the desk does not know the state (the connection to the engine is lost).
// The desk has no colour without a job: the status line has no cyan and no yellow. The DMX output stays the same.
// The garage rig sends only the Mover at rest: 5 at 1/21. With the Mover at full intensity it sends 255 at 1/6 and at 1/14.
const AT_REST = { first: 1, full: true, spot: 0, wash: 0, at21: 5, lit: 1 };
const AT_FULL = { first: 1, full: true, spot: 255, wash: 255, at21: 5, lit: 3 };

/** The debug mode of the output `output` (Q50): the Mover channels at 1/6 and 1/14, the colour macro at 1/21, and the number of channels of universe 1 that are not 0. */
async function levels(engine: string, output: number) {
  const { first, bytes } = await sent(engine, output);
  return { first, full: bytes.length >= 512, spot: bytes[5], wash: bytes[13], at21: bytes[20], lit: bytes.filter((value) => value !== 0).length };
}

/** The operator selects the kind of output in output setup, types its address when it has one, and adds it on universe 1. */
async function addOutput(page: Page, kind: "DDP" | "DMX USB Pro", address?: string) {
  const setup = page.getByRole("button", { name: "Add output" }).locator("..");
  await setup.getByRole("radio", { name: kind, exact: true }).click();
  if (address !== undefined) await setup.getByLabel("IP address", { exact: true }).fill(address);
  await setup.getByLabel("First universe", { exact: true }).fill("1");
  await setup.getByRole("button", { name: "Add output" }).click();
}

test("add a DDP output and a DMX USB Pro: only a line that runs has a green lamp, and the DMX output is the same; unplug the DMX USB Pro and its lamp goes; when the connection to the engine is lost no line has a lamp, and the lamp of the DDP output comes back with the connection", { tag: ["@OUTPUT-LAMP"] }, async ({ page, engine: ENGINE, adapters, clock, clockMode }) => {
  const udp = createSocket("udp4");
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const to = `127.0.0.1:${udp.address().port}`;
  const added: number[] = [];
  const widgets: Widget[] = [];
  // The window reaches the engine through a pipe. While `cut` is true the pipe takes no new connection, and `lose()` ends each connection that it has.
  let cut = false;
  const pipes = new Set<Socket>();
  const [host, port] = ENGINE.split(":");
  const pipe = createServer((window) => {
    if (cut) return window.destroy();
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
      await clock.advance(await framePeriod(ENGINE));
      await expect(ddp).toContainText(`DDP to ${to}, connecting`);
      await expectLamp(ddp, false, "a DDP output that connects");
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
    const programmer = page.getByRole("region", { name: "Programmer" });
    await programmer.getByRole("button", { name: "Mover", exact: true }).click();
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

    // The connection to the engine is lost. The desk shows the last state of each output, and no line says that its output runs: no line has a lamp.
    cut = true;
    lose();
    await expect(status).toHaveText("disconnected");
    await expectStatusColour(status, "red", "disconnected");
    for (const [line, name] of [[ddp, "DDP output"], [usb, "DMX USB Pro"]] as const) {
      await expect(line).toContainText("state not known");
      await expectLamp(line, false, `the ${name} when the connection is lost`);
    }

    // The window connects again. The DDP output runs, so its lamp comes back. The DMX USB Pro still reconnects: no lamp.
    // The window tries again after its retry time. That is a timer of the browser, so only the browser clock moves: a fake adapter that is gone fails each advance of the engine time.
    cut = false;
    if (clockMode === "virtual") await page.clock.runFor(1000);
    await expect(status).toHaveText("connected");
    await expectStatusColour(status, "neutral", "connected again");
    await expect(ddp).toContainText(/, running, \d+ a second/);
    await expect(usb).toContainText("DMX USB Pro, reconnecting");
    await expectLamp(ddp, true, "the DDP output after the connection comes back");
    await expectLamp(usb, false, "the DMX USB Pro that reconnects, after the connection comes back");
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
