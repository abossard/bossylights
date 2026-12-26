import type { Locator, Page } from "@playwright/test";
import { createSocket, type Socket } from "node:dgram";
import { EventEmitter } from "node:events";
import { copyFileSync } from "node:fs";
import type { Command, Reply, Request } from "../ui/src/engine-api.ts";
import { query, send } from "./api";
import { type Clock, expect, GARAGE, RETRY_MS, test as base } from "./engine";
import { coloursOf, programmerOf, showFader, undoOf, useLayout } from "./layout";
import { afterEmitted, afterEngine, afterPicture, transitioned } from "./settled";

const liveUrl = (engine: string) => `/?engine=ws://${engine}/api`;
const blackout = (page: Page) => page.getByRole("button", { name: /^Blackout/ });
/** The button in Execute of the cue stack that `recordBlueCue` records. */
const stack = (page: Page) => page.getByRole("region", { name: "Execute", exact: true }).getByRole("button", { name: /^Cue stack 1\b/ });
/** From this time on a press is a long press, on the clock of the engine. */
const LONG_PRESS_MS = 350;
const universe = 2;
const output = 14;
/** Record gives the first cue stack the look number 1. */
const look = 1;
const channel = (address: number) => ({ universe, address });
/** The fan of the Haze in the garage rig. */
const fan = { universe: 1, address: 26 };

async function accepted(engine: string, command: Command) {
  expect(await send(engine, command), JSON.stringify(command)).toBe("Accepted");
}

/** Sets the latch of Blackout: a press with Toggle changes it. */
async function latch(engine: string, on: boolean) {
  if ((await query(engine)).state.blackout_hold.latched !== on) await accepted(engine, { Blackout: { on: true, press: "Toggle" } });
}

/** What the window sends when a press on Blackout goes down and comes up: the engine decides what the press means (INTENT-ONLY). Space sends Flash, and the button Hybrid. A press on the button that the system takes is lost. */
const down = (press: "Flash" | "Hybrid"): Command => ({ Blackout: { on: true, press } });
const up = (press: "Flash" | "Hybrid"): Command => ({ Blackout: { on: false, press } });
const LOST: Command = "BlackoutLost";

interface Rig {
  fixture: number;
  /** Holds channel 1, the Red of the strip, at 200 by hand. */
  hold: () => Promise<unknown>;
  /** Waits for a new output frame with these bytes on channels 1 and 3. */
  frame: (red: number, blue?: number) => Promise<void>;
  /** Bytes 1 to 6 of the last DDP packet. */
  sent: () => number[] | undefined;
  /** The socket that gets the DDP packets: its event `message` is the event "the output sent a packet". */
  packets: Socket;
}

// The garage rig: LED Matrix line 1 is an RGBW strip at 2/1, the Hz-200 Haze with its fan is at 1/25.
// One output sends universes 1 and 2 in one frame. Each assertion changes a raw hold on the fan.
// The fan follows neither Master nor Blackout, so only a new output frame can make the assertion pass, also under Blackout.
const test = base.extend<{ rig: Rig }>({
  rig: async ({ engine }, use) => {
    const udp = createSocket("udp4");
    let bytes: Buffer | undefined;
    let fanByte: number | undefined;
    udp.on("message", (packet) => { // DDP has a ten-byte header. Universe 2 starts 512 bytes after universe 1.
      bytes = packet.subarray(10 + 512, 10 + 512 + 6);
      fanByte = packet[10 + fan.address - 1];
    });
    await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
    try {
      await accepted(engine, { SetOutput: {
        output, kind: { Ddp: { address: `127.0.0.1:${udp.address().port}`, color: "Rgb" } },
        universes: { first: 1, count: 2 }, rate: "30",
      } });
      try {
        const { patch } = await query(engine);
        const line = patch.find((fixture) => fixture.name === "LED Matrix line 1");
        expect(patch.find((fixture) => fixture.name === "Haze")).toMatchObject({ universe: fan.universe, address: fan.address - 1 });
        expect(line).toMatchObject({ universe, address: 1 });
        const hold = () => accepted(engine, { SetChannel: { channel: channel(1), value: 200 } });
        await hold();
        let marker = 90;
        const frame = async (red: number, blue = 0) => {
          marker++;
          await accepted(engine, { SetChannel: { channel: fan, value: marker } });
          await afterEmitted(udp, "message", () => bytes && [...bytes, fanByte]).toEqual([red, 0, blue, 0, 0, 0, marker]);
        };
        await frame(200);
        await use({ fixture: line!.fixture, hold, frame, sent: () => bytes && [...bytes], packets: udp });
      } finally {
        await latch(engine, false);
        await accepted(engine, { ReleaseChannel: { channel: channel(1) } });
        await accepted(engine, { ReleaseChannel: { channel: fan } });
      }
    } finally {
      udp.close();
      await accepted(engine, { RemoveOutput: { output } });
    }
  },
});

/**
 * Records the cue of these tests in the UI (STEP-REMOVE): in the programmer, a tap on LED Matrix line 1, Blue at 100%, and Record.
 * The strip has no dimmer channel and the cue has no intensity, so Blue 100% gives 255 (A 19). The desk stores the cue in "Cue stack 1",
 * and the cue stack starts. A press on its button stops it, so each test starts with the cue stack stopped.
 */
async function recordBlueCue(page: Page, rig: Rig) {
  await useLayout(page, "Programmer");
  const programmer = programmerOf(page);
  const strip = programmer.getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: "LED Matrix line 1", exact: true });
  await strip.click();
  await expect(strip).toHaveAttribute("aria-pressed", "true");
  await showFader(programmer.page(), "Blue");
  const blue = programmer.getByRole("slider", { name: "Blue", exact: true });
  await blue.focus();
  await blue.press("End");
  await expect(blue).toHaveAttribute("aria-valuenow", "100");
  await rig.frame(200, 255);
  await programmer.getByRole("button", { name: "Record", exact: true }).click();
  // Record takes the held channels into the cue and lets them go (PROGRAMMER-CHANNELS), so the test holds Red again.
  await rig.hold();
  await useLayout(page, "Show");
  await expect(stack(page)).toHaveAttribute("aria-pressed", "true");
  await rig.frame(200, 255);
  await stack(page).click();
  await expect(stack(page)).toHaveAttribute("aria-pressed", "false");
  await rig.frame(200);
}

async function openDesk(engine: string, page: Page) {
  await page.goto(liveUrl(engine));
  await expect(blackout(page)).toBeEnabled();
}

async function hold(engine: string, latched: boolean, holders: number) {
  await afterPicture(engine, ({ state }) => state.blackout_hold).toEqual({ latched, holders });
}

type PointerSample = [event: "pointerdown" | "pointerup" | "pointercancel" | "lostpointercapture", time: number, id?: number];

// Events in one call run before any engine reply. The time of an event has no effect: the engine measures how long a press is.
async function point(button: Locator, ...events: PointerSample[]) {
  await button.evaluate((element, events) => {
    for (const [event, time, pointerId = 1] of events) {
      const input = new PointerEvent(event, { pointerId, isPrimary: true, button: 0, bubbles: true });
      Object.defineProperty(input, "timeStamp", { value: time });
      element.dispatchEvent(input);
    }
  }, events);
}

/** The event `sent`: a page of the test sent a command to the engine, and `sentCommands` has it. */
const sentEvents = new EventEmitter();

function sentCommands(engine: string, page: Page): Command[] {
  const commands: Command[] = [];
  page.on("websocket", (ws) => {
    if (ws.url() !== `ws://${engine}/api`) return;
    ws.on("framesent", ({ payload }) => {
      const request: Request = JSON.parse(String(payload));
      if (typeof request === "object" && "Send" in request) {
        commands.push(request.Send.command);
        sentEvents.emit("sent");
      }
    });
  });
  return commands;
}

// Cut only this browser's connection. The next socket goes to the same running engine.
// From the time that the test arms `delay`, the old socket holds back each message of the engine: the reply of the next press and the messages behind it are lost with the old socket.
async function interruptible(engine: string, page: Page, { delay, clock }: { delay?: { armed: boolean }; clock?: Clock } = {}) {
  const newCommands: Command[] = [];
  const connections = new EventEmitter();
  let opened = 0;
  let disconnect: () => Promise<void>;
  await page.routeWebSocket(`ws://${engine}/api`, (client) => {
    const server = client.connectToServer();
    opened++;
    connections.emit("opened");
    disconnect = async () => { await Promise.all([server.close(), client.close()]); };
    if (opened > 1) {
      client.onMessage((message) => {
        const request: Request = JSON.parse(String(message));
        if (typeof request === "object" && "Send" in request) newCommands.push(request.Send.command);
        server.send(message);
      });
    } else if (delay) {
      server.onMessage((message) => {
        if (!delay.armed) client.send(message);
      });
    }
  });
  return async () => {
    const previous = opened;
    await disconnect();
    if (clock) {
      // The window sets its retry when it sees the loss, so the time of its clock goes on only after that.
      await expect(page.getByTestId("status")).toHaveText("disconnected");
      await clock.advance(RETRY_MS);
    }
    await afterEmitted(connections, "opened", () => opened).toBe(previous + 1);
    await expect(blackout(page)).toBeEnabled();
    return newCommands;
  };
}

test("a tapped Blackout stays dark after the window closes until a long release, including after a cancelled press", { tag: "@f-panic" }, async ({ page, context, engine, rig, clock }) => {
  const commands = sentCommands(engine, page);
  await openDesk(engine, page);
  const other = await context.newPage();
  await openDesk(engine, other);

  await point(blackout(page), ["pointerdown", 100], ["pointerup", 101], ["pointerdown", 110], ["pointerup", 111]);
  await afterEmitted(sentEvents, "sent", () => [...commands]).toEqual([down("Hybrid"), up("Hybrid"), down("Hybrid"), up("Hybrid")]);
  await hold(engine, false, 0);
  await rig.frame(200);

  await point(blackout(page), ["pointerdown", 1000]);
  await hold(engine, false, 1);
  await rig.frame(0);
  await point(blackout(page), ["pointerup", 1349]);
  await hold(engine, true, 0);
  await page.close();
  await rig.frame(0);
  await other.reload();
  await expect(blackout(other)).toHaveAccessibleName("Blackout on");

  // A long press ends the latch that was on when it began. With no latch, it holds Blackout only while the finger is down, also while Space is down.
  await point(blackout(other), ["pointerdown", 2000]);
  await hold(engine, true, 1);
  await clock.advance(LONG_PRESS_MS);
  await point(blackout(other), ["pointerup", 2350]);
  await hold(engine, false, 0);
  await rig.frame(200);
  await other.keyboard.down("Space");
  await point(blackout(other), ["pointerdown", 2400]);
  await hold(engine, false, 1);
  await clock.advance(LONG_PRESS_MS);
  await point(blackout(other), ["pointerup", 2750]);
  await hold(engine, false, 1);
  await rig.frame(0);
  await other.keyboard.up("Space");
  await hold(engine, false, 0);
  await rig.frame(200);

  await latch(engine, true);
  await expect(blackout(other)).toHaveAccessibleName("Blackout on");
  await point(blackout(other), ["pointerdown", 3000]);
  await point(blackout(other), ["pointercancel", 3001]);
  await hold(engine, true, 0);
  await rig.frame(0);
  await latch(engine, false);
  await hold(engine, false, 0);
  await expect(blackout(other)).toHaveAccessibleName("Blackout");
  await rig.frame(200);
});

async function enter(page: Page, repeat: boolean) {
  await page.keyboard.down("Enter");
  if (repeat) {
    await page.keyboard.down("Enter");
    await page.keyboard.down("Enter");
  }
  await page.keyboard.up("Enter");
}

test("one Enter press or a held Enter toggles focused Blackout exactly once", { tag: "@f-panic" }, async ({ page, engine, rig }) => {
  const commands = sentCommands(engine, page);
  await openDesk(engine, page);
  await blackout(page).focus();
  for (const repeat of [false, true]) {
    const start = commands.length;
    await enter(page, repeat);
    await hold(engine, !repeat, 0);
    await rig.frame(repeat ? 200 : 0);
    expect(commands.slice(start)).toEqual([down("Hybrid"), up("Hybrid")]);
  }
});

type WindowLoss = "blur" | "hidden";

async function loseWindow(page: Page, loss: WindowLoss) {
  await page.evaluate((loss) => {
    if (loss === "blur") {
      window.dispatchEvent(new Event("blur"));
    } else {
      Object.defineProperty(document, "hidden", { configurable: true, value: true });
      document.dispatchEvent(new Event("visibilitychange"));
      Reflect.deleteProperty(document, "hidden");
    }
  }, loss);
}

for (const loss of ["blur", "hidden"] as const) {
  test(`Blackout releases each held input once when the window reports ${loss}`, { tag: "@f-panic" }, async ({ page, engine, rig }) => {
    const commands = sentCommands(engine, page);
    await openDesk(engine, page);
    for (const [source, latched] of [["Space", false], ["pointer", false], ["both", false], ["both", true]] as const) {
      await latch(engine, latched);
      await expect(blackout(page)).toHaveAccessibleName(latched ? "Blackout on" : "Blackout");
      const start = commands.length;
      if (source !== "pointer") await page.keyboard.down("Space");
      if (source !== "Space") await point(blackout(page), ["pointerdown", 1000]);
      await hold(engine, latched, 1);
      await rig.frame(0);
      await loseWindow(page, loss);
      await hold(engine, latched, 0);
      await rig.frame(latched ? 0 : 200);
      await page.keyboard.up("Space");
      await point(blackout(page), ["pointerup", 1001], ["pointerup", 1002], ["lostpointercapture", 1003]);
      await rig.frame(latched ? 0 : 200);
      // The window tells of each press. A loss of the window is no tap, so the hold of the button ends as lost.
      const presses = source === "both" ? (["Flash", "Hybrid"] as const) : ([source === "Space" ? "Flash" : "Hybrid"] as const);
      expect(commands.slice(start), source).toEqual([...presses.map(down), ...presses.map((press) => (press === "Flash" ? up(press) : LOST))]);
    }
  });
}

test("Space, the pointer and another desk each keep Blackout dark until their own release", { tag: "@f-panic" }, async ({ page, context, engine, rig, clock }) => {
  const reconnect = await interruptible(engine, page, { clock });
  await openDesk(engine, page);
  const button = blackout(page);
  await button.focus();
  // Both release orders on one connection.
  for (const first of ["pointer", "Space"]) {
    await page.keyboard.down("Space");
    await point(button, ["pointerdown", 1000]);
    if (first === "pointer") await point(button, ["pointercancel", 1350]);
    else await page.keyboard.up("Space");
    await hold(engine, false, 1);
    await rig.frame(0);
    if (first === "pointer") await page.keyboard.up("Space");
    else await point(button, ["pointercancel", 1001]);
    await hold(engine, false, 0);
    await rig.frame(200);
  }

  // The system takes a press on the button while Space is down. The next press on the button is a long one, and Space still holds after it.
  await page.keyboard.down("Space");
  await point(button, ["pointerdown", 1400], ["pointercancel", 1401], ["pointerdown", 1402]);
  await hold(engine, false, 1);
  await clock.advance(LONG_PRESS_MS);
  await point(button, ["pointerup", 1800]);
  await hold(engine, false, 1);
  await rig.frame(0);
  await page.keyboard.up("Space");
  await hold(engine, false, 0);
  await rig.frame(200);

  const other = await context.newPage();
  const otherCommands = sentCommands(engine, other);
  await openDesk(engine, other);
  await point(blackout(other), ["pointerdown", 2000], ["pointerup", 2350, 2]);
  await hold(engine, false, 1);
  await rig.frame(0);
  await point(button, ["pointerdown", 2000]);
  await hold(engine, false, 2);
  const newCommands = await reconnect();
  const otherStillHolds = async (message: string) => {
    await afterPicture(engine, ({ state }) => ({
      hold: state.blackout_hold, newCommands, otherCommands,
    }), { message }).toEqual({
      hold: { latched: false, holders: 1 }, newCommands: [], otherCommands: [down("Hybrid")],
    });
  };
  await otherStillHolds("reconnecting drops only this desk's hold");
  await point(button, ["pointerup", 2001]); // The press belonged to the closed socket.
  await otherStillHolds("a late up sends nothing on the new socket");
  await rig.frame(0);
  await point(blackout(other), ["lostpointercapture", 2001]);
  await hold(engine, false, 0);
  await rig.frame(200);
});

// STEP-REMOVE: the test records its cue in the UI, and the button of the cue stack in Execute takes the place of the old look pad.
// The button is a toggle: a press starts or stops the cue stack (Flash and Hybrid come with EXEC-GRID).
test("the button of a recorded cue stack follows the engine on two desks, through Space, Enter and reconnect", { tag: ["@r-first60", "@STEP-REMOVE", "@BUTTON-GESTURE"] }, async ({ page, context, engine, rig }) => {
  const commands = sentCommands(engine, page);
  await openDesk(engine, page);
  await recordBlueCue(page, rig);
  const other = await context.newPage();
  const otherCommands = sentCommands(engine, other);
  await openDesk(engine, other);
  await expect(stack(other)).toHaveAttribute("aria-pressed", "false");

  // Space on the focused button holds Blackout. It does not press the button.
  await stack(page).focus();
  await page.keyboard.down("Space");
  await hold(engine, false, 1);
  await rig.frame(0);
  await page.keyboard.up("Space");
  await hold(engine, false, 0);
  await expect(stack(page)).toHaveAttribute("aria-pressed", "false");
  await rig.frame(200);

  // A press on one desk starts the cue stack, and the other desk shows it. A press on the other desk stops it.
  // BUTTON-GESTURE: each press sends the press and the release of the button. The engine starts or stops the cue stack, so a start and a stop send the same two commands.
  const pressed = commands.length;
  await stack(page).click();
  await expect(stack(other)).toHaveAttribute("aria-pressed", "true");
  await rig.frame(200, 255);
  await stack(other).click();
  await expect(stack(page)).toHaveAttribute("aria-pressed", "false");
  await rig.frame(200);
  const gesture = commands.slice(pressed);
  expect(gesture).toHaveLength(2);

  // Enter on the focused button starts the cue stack, and a held Enter stops it. Each press sends the same press and release as a click.
  await stack(page).focus();
  for (const running of [true, false]) {
    const start = commands.length;
    await enter(page, !running);
    await expect(stack(other)).toHaveAttribute("aria-pressed", String(running));
    await (running ? rig.frame(200, 255) : rig.frame(200));
    expect(commands.slice(start)).toEqual(gesture);
  }
  expect(otherCommands).toEqual(gesture);

  // A reload shows the state of the engine.
  await stack(other).click();
  await rig.frame(200, 255);
  await page.reload();
  await expect(stack(page)).toHaveAttribute("aria-pressed", "true");
  await stack(page).click();
  await expect(stack(other)).toHaveAttribute("aria-pressed", "false");
  await rig.frame(200);

  // The connection breaks while the reply of a press is in transit. The new connection shows the cue stack that runs and sends no command again.
  const delay = { armed: false };
  const reconnect = await interruptible(engine, page, { delay });
  await page.reload();
  await expect(stack(page)).toBeEnabled();
  delay.armed = true;
  await stack(page).click();
  await rig.frame(200, 255); // The cue stack really started. Its reply is still in transit.
  const newCommands = await reconnect();
  await expect(stack(page)).toHaveAttribute("aria-pressed", "true");
  // Exercise the fresh connection so a delayed command from the old one cannot hide.
  await page.keyboard.down("Space");
  await hold(engine, false, 1);
  await page.keyboard.up("Space");
  await hold(engine, false, 0);
  await rig.frame(200, 255);
  expect(newCommands).toEqual([down("Flash"), up("Flash")]);
});

test("a refused press is shown without moving the button, and a push of the engine cannot take the reply of the next command", { tag: ["@r-first60", "@STEP-REMOVE"] }, async ({ page, engine, rig }) => {
  const refused: Reply = { Refused: { reason: "QueueFull" } };
  /** The test sets it before a click: the next command of the page, the press of the button, gets the refusal QueueFull and does not go to the engine. */
  let refuseNext = false;
  await page.routeWebSocket(`ws://${engine}/api`, (client) => {
    const server = client.connectToServer();
    client.onMessage((message) => {
      const request: Request = JSON.parse(String(message));
      if (refuseNext && typeof request === "object" && "Send" in request) {
        refuseNext = false;
        client.send(JSON.stringify(refused));
        return;
      }
      server.send(message);
    });
    /** The newest change that the engine pushed. */
    let change: string | Buffer | undefined;
    server.onMessage((message) => {
      const reply: Reply = JSON.parse(String(message));
      if (typeof reply === "object" && "Changed" in reply) change = message;
      else if (!(typeof reply === "object" && "Picture" in reply) && change !== undefined) client.send(change); // A subscription push between each Send and its ordered reply.
      client.send(message);
    });
  });

  await openDesk(engine, page);
  // Record started the cue stack, and the press on its button stopped it, with a push before each reply.
  await recordBlueCue(page, rig);

  const before = await stack(page).boundingBox();
  refuseNext = true;
  await stack(page).click();
  await expect(page.getByRole("alert")).toHaveText("The engine's command queue is full.");
  expect(await stack(page).boundingBox(), "#433: the refusal line does not move the button").toEqual(before);
  await expect(stack(page)).toHaveAttribute("aria-pressed", "false");
  await rig.frame(200);

  await stack(page).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await rig.frame(200, 255);
  await expect(stack(page)).toHaveAttribute("aria-pressed", "true");
  await stack(page).click();
  await expect(stack(page)).toHaveAttribute("aria-pressed", "false");
  await rig.frame(200);
});

// GO-LARGE (owner, 2026-12-22; product audit): Go and Release all are filled while the desk has its engine. With no engine they do nothing, so they look off as Back does: the operator sees no filled button that does not work.
test("#432 an off Blackout, an off cue stack button and an off Undo keep the focus, say why and send nothing", { tag: ["@r-why", "@STEP-REMOVE", "@EXECUTE-LOOK", "@GO-LARGE", "@RELEASE-PLACE", "@SMALL-REST", "@UNDO-GONE"] }, async ({ page, engine, rig, openShow }, testInfo) => {
  const commands: Command[] = [];
  let cut = false;
  let disconnect = async () => {};
  const through = (address: string) => page.routeWebSocket(`ws://${address}/api`, (client) => {
    if (cut) return client.close(); // The window stays without its engine until the cut ends.
    const server = client.connectToServer();
    disconnect = async () => { await Promise.all([server.close(), client.close()]); };
    client.onMessage((message) => {
      const request: Request = JSON.parse(String(message));
      if (typeof request === "object" && "Send" in request) commands.push(request.Send.command);
      server.send(message);
    });
  });
  await through(engine);
  const undo = undoOf(page);
  const offWithNoEngine = async (control: Locator) => {
    await expect(control).toHaveAttribute("aria-disabled", "true");
    await expect(control).toHaveAccessibleDescription("Engine not connected");
  };
  // UNDO-GONE: with no change to take back, Undo gives the reason of the desk too, and not "No change to undo". The output of the rig is a change, so another engine has the show with no change.
  const show = testInfo.outputPath("unchanged.bossylights");
  copyFileSync(GARAGE, show);
  const unchanged = await openShow(show);
  await through(unchanged);
  await openDesk(unchanged, page);
  await expect(undo).toHaveAccessibleDescription("No change to undo");
  cut = true;
  await disconnect();
  await offWithNoEngine(undo);
  cut = false;
  await openDesk(engine, page);
  await recordBlueCue(page, rig);
  await accepted(engine, { SetTiming: { look, timing: "Cue" } });
  await expect(undo, "Undo has a change to take back").not.toHaveAttribute("aria-disabled", "true");
  const [go, back, releaseAll] = ["Go", "Back", "Release all"].map((name) => page.getByRole("button", { name, exact: true }));
  const grounds = async () => {
    await transitioned(page);
    return (await Promise.all([go, back, releaseAll].map((button) => coloursOf(button)))).map(([{ ground }]) => ground);
  };
  await expect(go).toBeEnabled();
  const [goOn, backOn, releaseOn] = await grounds();
  expect(goOn, "Go is filled").not.toEqual(backOn);
  expect(releaseOn, "Release all is filled as Go").toEqual(goOn);
  const start = commands.length;
  await expect(stack(page)).toBeEnabled();
  cut = true;
  await disconnect();
  for (const control of [blackout(page), stack(page), undo]) await offWithNoEngine(control);
  const [goOff, backOff, releaseOff] = await grounds();
  expect({ go: goOff, releaseAll: releaseOff }, "Go and Release all with no engine have the ground of Back, and no fill").toEqual({ go: backOff, releaseAll: backOff });
  const reached = new Set<string>();
  await page.locator("body").focus();
  for (let tab = 0; tab < 60 && reached.size < 2; tab++) {
    await page.keyboard.press("Tab");
    if (await blackout(page).evaluate((control) => control === document.activeElement)) reached.add("Blackout");
    if (await stack(page).evaluate((control) => control === document.activeElement)) reached.add("Cue stack 1");
  }
  expect([...reached].sort(), "Tab reaches both").toEqual(["Blackout", "Cue stack 1"]);

  for (const control of [blackout(page), stack(page), undo]) {
    await control.click({ force: true });
    await control.focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press(" ");
    await point(control, ["pointerdown", 1000], ["pointerup", 1400]);
  }
  await rig.frame(200);
  await hold(engine, false, 0);

  cut = false;
  await expect(blackout(page)).toBeEnabled();
  await expect(stack(page)).toBeEnabled();
  await expect(stack(page)).toHaveAttribute("aria-pressed", "false");
  expect(commands.slice(start)).toEqual([]);
  expect((await query(engine)).state.plays.filter((play) => play.look === look)).toEqual([]);
  await rig.frame(200);
});

/** Returns bytes 1 to 6 of `universe` as the frame view draws them. */
const shown = (page: Page, universe: number) =>
  page.getByTestId("frame").evaluate((view, universe) =>
    Array.from({ length: 6 }, (_, at) => Number(view.querySelector(`[data-channel="${universe}/${at + 1}"]`)?.getAttribute("data-value"))), universe);

// The frame view draws the bytes that the output sends (FR5.1, DP5.1, #634). Master is a byte on the wire (DP2.2).
test("the frame view shows the bytes on the wire: a press on the button of a cue stack, Master and Blackout", { tag: ["@f-frame", "@STEP-REMOVE"] }, async ({ page, engine, rig }) => {
  try {
    await openDesk(engine, page);
    await recordBlueCue(page, rig);
    await useLayout(page, "Outputs");
    // The RGB output sends 341 whole pixels: 1/1 to 2/511. Channel 512 of universe 2 is not on the wire.
    await accepted(engine, { SetChannel: { channel: channel(512), value: 77 } });
    const unsent = page.locator(`[data-channel="${universe}/512"]`);
    await expect(unsent).toHaveAttribute("data-value", "77");
    await expect(unsent).toHaveAttribute("data-sent", "false");
    await expect(page.locator(`[data-channel="${universe}/510"]`)).toHaveAttribute("data-sent", "true");
    await expect(page.getByTestId("frame-lit")).not.toContainText(`${universe}/512`);
    const master = page.getByRole("slider", { name: "Grand Master" });
    // The fader steps from the value that the engine reports. Each key waits for that value.
    const keys = (...keys: [string, string][]) => async () => {
      await master.focus();
      for (const [key, percent] of keys) {
        await page.keyboard.press(key);
        await expect(master).toHaveAttribute("aria-valuenow", percent);
      }
    };
    // Each entry is [step, what the hand does, wire bytes 1 to 3 after it, Master in the engine, the fader in percent].
    const steps: [string, () => Promise<void>, number[], number, string][] = [
      ["a press on the button starts the cue stack", async () => { await useLayout(page, "Show"); await stack(page).click(); }, [200, 0, 255], 255, "100"],
      ["Master at 0 is dark", keys(["Home", "0"]), [0, 0, 0], 0, "0"],
      ["Master at 50% sends 128: one rounding", keys(...["10", "20", "30", "40", "50"].map((percent): [string, string] => ["PageUp", percent])), [100, 0, 128], 128, "50"],
      ["Master at 100% sends 255", keys(["End", "100"]), [200, 0, 255], 255, "100"],
      ["a tapped Blackout is dark", () => point(blackout(page), ["pointerdown", 200], ["pointerup", 201]), [0, 0, 0], 255, "100"],
    ];
    for (const [step, hand, wire, level, percent] of steps) {
      await hand();
      await useLayout(page, "Outputs");
      await afterEmitted(rig.packets, "message", () => rig.sent()?.slice(0, 3), step).toEqual(wire);
      await afterEngine(async () => (await query(engine)).state.master, step).toBe(level);
      await expect(master, step).toHaveAttribute("aria-valuenow", percent);
      await afterEngine(async () => JSON.stringify(await shown(page, universe)) === JSON.stringify(rig.sent()), `${step}: the screen shows the wire`).toBe(true);
    }
  } finally {
    await accepted(engine, { ReleaseChannel: { channel: channel(512) } });
    await accepted(engine, { SetMaster: { level: 255 } });
  }
});

// Without its engine, the frame view does not claim a value on the light (FR5.1, P4).
test("the frame view says the engine is not connected when its socket closes", { tag: ["@f-frame", "@STEP-REMOVE"] }, async ({ page, engine, rig }) => {
  let cut = false;
  let disconnect = async () => {};
  await page.routeWebSocket(`ws://${engine}/api`, (client) => {
    if (cut) return client.close(); // The window stays without its engine until the test ends.
    const server = client.connectToServer();
    disconnect = async () => { await Promise.all([server.close(), client.close()]); };
  });
  await openDesk(engine, page);
  await recordBlueCue(page, rig);
  await stack(page).click();
  await rig.frame(200, 255);
  await useLayout(page, "Outputs");
  const lit = page.getByTestId("frame-lit");
  await expect(lit).toContainText("2/3 255");
  cut = true;
  await disconnect();
  await expect(lit).toHaveText(/^Engine not connected\. The last frame it sent: .*2\/3 255/);
});

// FR2.2: a key step before the engine reports the last one starts from the value sent, so fast steps add up.
test("two Master key steps in one turn add up", { tag: "@f-frame" }, async ({ page, engine }) => {
  try {
    await openDesk(engine, page);
    const master = page.getByRole("slider", { name: "Grand Master" });
    await master.focus();
    await page.keyboard.press("Home");
    await expect(master).toHaveAttribute("aria-valuenow", "0");
    await master.evaluate((fader) => {
      for (let step = 0; step < 2; step++) fader.dispatchEvent(new KeyboardEvent("keydown", { key: "PageUp", bubbles: true }));
    });
    await expect(master).toHaveAttribute("aria-valuenow", "20");
    await afterEngine(async () => (await query(engine)).state.master).toBe(51);
  } finally {
    await accepted(engine, { SetMaster: { level: 255 } });
  }
});
