import type { Locator, Page } from "@playwright/test";
import { createSocket } from "node:dgram";
import type { Command, Light, Reply, Request } from "../ui/src/engine-api.ts";
import { query, send } from "./api";
import { expect, test as base } from "./engine";

const liveUrl = (engine: string) => `/?engine=ws://${engine}/api`;
const blackout = (page: Page) => page.getByRole("button", { name: /^Blackout/ });
const pad = (page: Page) => page.getByRole("button", { name: /^Deep blue/ });
const universe = 2;
const output = 14;
const look = 1;
const channel = (address: number) => ({ universe, address });

async function accepted(engine: string, command: Command) {
  expect(await send(engine, command), JSON.stringify(command)).toBe("Accepted");
}

interface Rig {
  fixture: number;
  /** Waits for a new output frame with these bytes on channels 1 and 3. */
  frame: (red: number, blue?: number) => Promise<void>;
  /** Bytes 1 to 6 of the last DDP packet. */
  sent: () => number[] | undefined;
}

// Universe 2 has one RGB pixel, a channel that nobody patched, then the Hz-200 haze and fan.
// Each assertion changes a raw hold on the fan. The fan follows neither Master nor Blackout, so
// only a new output frame can make the assertion pass, also under Blackout.
const test = base.extend<{ rig: Rig }>({
  rig: async ({ engine }, use) => {
    const udp = createSocket("udp4");
    let bytes: Buffer | undefined;
    udp.on("message", (packet) => { bytes = packet.subarray(10, 16); }); // DDP has a ten-byte header.
    await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
    try {
      await accepted(engine, { SetOutput: {
        output, kind: { Ddp: { address: `127.0.0.1:${udp.address().port}`, color: "Rgb" } },
        universes: { first: universe, count: 1 }, rate: "30",
      } });
      const fixtures: number[] = [];
      try {
        await expect.poll(async () => (await query(engine)).library).toHaveProperty("Read");
        const patch: Command[] = [
          { PatchStrip: { name: "Pixel", pixels: 1, color: "Rgb", at: channel(1) } },
          { Patch: { name: "Hazer", maker: "Stairville", model: "Hz-200 DMX", mode: "Default", at: channel(5) } },
        ];
        for (const command of patch) {
          const reply = await send(engine, command);
          if (typeof reply !== "object" || !("Patched" in reply)) throw new Error(JSON.stringify(reply));
          fixtures.push(reply.Patched.fixture);
        }
        await accepted(engine, { SetChannel: { channel: channel(1), value: 200 } });
        let marker = 90;
        const frame = async (red: number, blue = 0) => {
          marker++;
          await accepted(engine, { SetChannel: { channel: channel(6), value: marker } });
          await expect.poll(() => bytes && [...bytes]).toEqual([red, 0, blue, 0, 0, marker]);
        };
        await frame(200);
        await use({ fixture: fixtures[0], frame, sent: () => bytes && [...bytes] });
      } finally {
        await accepted(engine, { SetBlackoutLatch: { on: false } });
        await accepted(engine, { ReleaseChannel: { channel: channel(1) } });
        await accepted(engine, { ReleaseChannel: { channel: channel(6) } });
        for (const fixture of fixtures) await accepted(engine, { Unpatch: { fixture } });
      }
    } finally {
      udp.close();
      await accepted(engine, { RemoveOutput: { output } });
    }
  },
});

async function putBlueLook(engine: string, fixture: number) {
  const target = { Fixture: { fixture } };
  const values: Light = { intensity: 65535, colour: { red: 0, green: 0, blue: 65535 }, position: null, zoom: null, gobos: [null, null, null] };
  await accepted(engine, { PutStep: { look, name: "Deep blue", step: { target, values } } });
}

async function removeTestLook(engine: string) {
  for (const { play } of (await query(engine)).state.plays.filter((play) => play.look === look)) {
    await accepted(engine, { EndFlash: { play } });
    await accepted(engine, { ReleaseHold: { play } });
  }
  await accepted(engine, { RemoveLook: { look } });
}

async function openDesk(engine: string, page: Page) {
  await page.goto(liveUrl(engine));
  await expect(blackout(page)).toBeEnabled();
}

async function hold(engine: string, latched: boolean, holders: number) {
  await expect.poll(async () => (await query(engine)).state.blackout_hold).toEqual({ latched, holders });
}

type PointerSample = [event: "pointerdown" | "pointerup" | "pointercancel" | "lostpointercapture", time: number, id?: number];

// The elapsed time is input to the gesture. Events in one call run before any engine reply.
async function point(button: Locator, ...events: PointerSample[]) {
  await button.evaluate((element, events) => {
    for (const [event, time, pointerId = 1] of events) {
      const input = new PointerEvent(event, { pointerId, isPrimary: true, button: 0, bubbles: true });
      Object.defineProperty(input, "timeStamp", { value: time });
      element.dispatchEvent(input);
    }
  }, events);
}

function sentCommands(engine: string, page: Page): Command[] {
  const commands: Command[] = [];
  page.on("websocket", (ws) => {
    if (ws.url() !== `ws://${engine}/api`) return;
    ws.on("framesent", ({ payload }) => {
      const request: Request = JSON.parse(String(payload));
      if (typeof request === "object" && "Send" in request) commands.push(request.Send.command);
    });
  });
  return commands;
}

// Cut only this browser's connection. The next socket goes to the same running engine.
// A delayed Started and the replies behind it are lost with the old socket.
async function interruptible(engine: string, page: Page, delayStarted = false) {
  const newCommands: Command[] = [];
  let opened = 0;
  let disconnect: () => Promise<void>;
  await page.routeWebSocket(`ws://${engine}/api`, (client) => {
    const server = client.connectToServer();
    opened++;
    disconnect = async () => { await Promise.all([server.close(), client.close()]); };
    if (opened > 1) {
      client.onMessage((message) => {
        const request: Request = JSON.parse(String(message));
        if (typeof request === "object" && "Send" in request) newCommands.push(request.Send.command);
        server.send(message);
      });
    } else if (delayStarted) {
      let delayed = false;
      server.onMessage((message) => {
        const reply: Reply = JSON.parse(String(message));
        if (typeof reply === "object" && "Started" in reply) delayed = true;
        if (!delayed) client.send(message);
      });
    }
  });
  return async () => {
    const previous = opened;
    await disconnect();
    await expect.poll(() => opened).toBe(previous + 1);
    await expect(blackout(page)).toBeEnabled();
    return newCommands;
  };
}

test("a tapped Blackout stays dark after the window closes until a long release, including after a cancelled press", { tag: "@f-panic" }, async ({ page, context, engine, rig }) => {
  const commands = sentCommands(engine, page);
  await openDesk(engine, page);
  const other = await context.newPage();
  await openDesk(engine, other);

  await point(blackout(page), ["pointerdown", 100], ["pointerup", 101], ["pointerdown", 110], ["pointerup", 111]);
  await expect.poll(() => commands.flatMap((command) =>
    typeof command === "object" && "SetBlackoutLatch" in command ? [command.SetBlackoutLatch.on] : []
  )).toEqual([true, false]);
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

  await point(blackout(other), ["pointerdown", 2000]);
  await point(blackout(other), ["pointerup", 2350]);
  await hold(engine, false, 0);
  await rig.frame(200);

  await accepted(engine, { SetBlackoutLatch: { on: true } });
  await expect(blackout(other)).toHaveAccessibleName("Blackout on");
  await point(blackout(other), ["pointerdown", 3000]);
  await point(blackout(other), ["pointercancel", 3001]);
  await hold(engine, true, 0);
  await rig.frame(0);
  await accepted(engine, { SetBlackoutLatch: { on: false } });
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
    expect(commands.slice(start)).toEqual([
      { Blackout: { on: true } }, { SetBlackoutLatch: { on: !repeat } }, { Blackout: { on: false } },
    ]);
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
      await accepted(engine, { SetBlackoutLatch: { on: latched } });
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
      expect(commands.slice(start), source).toEqual([{ Blackout: { on: true } }, { Blackout: { on: false } }]);
    }
  });
}

test("Space, the pointer and another desk each keep Blackout dark until their own release", { tag: "@f-panic" }, async ({ page, context, engine, rig }) => {
  const reconnect = await interruptible(engine, page);
  await openDesk(engine, page);
  const button = blackout(page);
  await button.focus();
  // Both release orders on one connection.
  for (const first of ["pointer", "Space"]) {
    await page.keyboard.down("Space");
    await point(button, ["pointerdown", 1000]);
    if (first === "pointer") await point(button, ["pointerup", 1350]);
    else await page.keyboard.up("Space");
    await hold(engine, false, 1);
    await rig.frame(0);
    if (first === "pointer") await page.keyboard.up("Space");
    else await point(button, ["pointercancel", 1001]);
    await hold(engine, false, 0);
    await rig.frame(200);
  }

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
    await expect.poll(async () => ({
      hold: (await query(engine)).state.blackout_hold, newCommands, otherCommands,
    }), { message }).toEqual({
      hold: { latched: false, holders: 1 }, newCommands: [], otherCommands: [{ Blackout: { on: true } }],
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

test("a saved pad follows the engine through held Enter, cancelled flashes and reconnect", { tag: "@r-first60" }, async ({ page, context, engine, rig }) => {
  const commands = sentCommands(engine, page);
  await openDesk(engine, page);
  await putBlueLook(engine, rig.fixture);
  try {
    const other = await context.newPage();
    const otherCommands = sentCommands(engine, other);
    await openDesk(engine, other);
    await expect(pad(page)).toHaveAttribute("data-state", "idle");
    await pad(page).focus();
    await page.keyboard.down("Space");
    await hold(engine, false, 1);
    await rig.frame(0);
    await page.keyboard.up("Space");
    await hold(engine, false, 0);
    await expect(pad(page)).toHaveAttribute("data-state", "idle");
    await rig.frame(200);
    await point(pad(page), ["pointerdown", 1000]);
    await point(pad(page), ["pointerup", 1001]);
    await expect(pad(other)).toHaveAttribute("data-state", "manual");
    await rig.frame(200, 255);
    for (const loss of ["pointercancel", "blur", "hidden"] as const) {
      await point(pad(other), ["pointerdown", 1500]);
      if (loss === "pointercancel") await point(pad(other), ["pointercancel", 1501]);
      else await loseWindow(other, loss);
      await point(pad(other), ["pointerup", 1502]);
      await expect(pad(page)).toHaveAttribute("data-state", "manual");
      await rig.frame(200, 255);
      expect(otherCommands, loss).toEqual([]);
    }
    await point(pad(other), ["pointerdown", 2000]);
    await point(pad(other), ["pointerup", 2350]);
    await expect(pad(page)).toHaveAttribute("data-state", "idle");
    await rig.frame(200); // A pad switched off shows what is under it in the next frame (#416).

    for (const loss of ["pointercancel", "blur", "hidden"] as const) {
      await point(pad(page), ["pointerdown", 3000]);
      await rig.frame(200, 255);
      if (loss === "pointercancel") await point(pad(page), ["pointercancel", 3001]);
      else await loseWindow(page, loss);
      await expect(pad(other)).toHaveAttribute("data-state", "idle");
      await point(pad(page), ["pointerup", 3002], ["pointerup", 3003]);
      await rig.frame(200);
    }

    await pad(page).focus();
    for (const repeat of [false, true]) {
      const start = commands.length;
      await enter(page, repeat);
      await expect(pad(other)).toHaveAttribute("data-state", repeat ? "idle" : "manual");
      await (repeat ? rig.frame(200) : rig.frame(200, 255));
      expect(commands.slice(start).map((command) => Object.keys(command)[0])).toEqual([repeat ? "StopLook" : "StartLook"]);
    }

    // Both events run before the browser can receive Started. The engine must see
    // the flash end with the exact play ID it returned to this connection.
    const start = commands.length;
    await page.reload();
    await expect(pad(page)).toBeEnabled();
    await point(pad(page), ["pointerdown", 4000], ["pointercancel", 4001]);
    await expect.poll(() => commands.slice(start).map((command) => Object.keys(command)[0])).toEqual(["StartLook", "EndFlash"]);
    await expect.poll(async () => (await query(engine)).state.plays.filter((play) => play.look === look)).toEqual([]);
    await rig.frame(200);

    const reconnect = await interruptible(engine, page, true);
    await page.reload();
    await expect(pad(page)).toBeEnabled();
    await point(pad(page), ["pointerdown", 5000]);
    await rig.frame(200, 255); // The look really started. Its Started reply is still in transit.
    await point(pad(page), ["pointercancel", 5001]);
    const newCommands = await reconnect();
    const restarted = await send(engine, { StartLook: { look, rank: "Manual" } });
    expect(restarted).toHaveProperty("Started");
    await expect(pad(page)).toHaveAttribute("data-state", "manual");
    // Exercise the fresh connection so a delayed end from the old one cannot hide.
    await page.keyboard.down("Space");
    await hold(engine, false, 1);
    await page.keyboard.up("Space");
    await hold(engine, false, 0);
    await rig.frame(200, 255);
    expect(newCommands).toEqual([{ Blackout: { on: true } }, { Blackout: { on: false } }]);
  } finally {
    await removeTestLook(engine);
  }
});

test("a refused press is shown without moving the pad, and a health push cannot take the next flash's Started reply", { tag: "@r-first60" }, async ({ page, engine, rig }) => {
  const health: Reply = { Health: { health: (await query(engine)).health, events: [], missed: 0 } };
  const refused: Reply = { Refused: { reason: "QueueFull" } };
  type Id = Extract<Reply, { Started: unknown }>["Started"]["play"];
  const started: Id[] = [];
  const ended: Id[] = [];
  let refuseFirstStart = true;
  await page.routeWebSocket(`ws://${engine}/api`, (client) => {
    const server = client.connectToServer();
    client.onMessage((message) => {
      const request: Request = JSON.parse(String(message));
      if (typeof request === "object" && "Send" in request && typeof request.Send.command === "object") {
        const command = request.Send.command;
        if ("StartLook" in command && command.StartLook.look === look && refuseFirstStart) {
          refuseFirstStart = false;
          client.send(JSON.stringify(refused));
          return;
        }
        if ("EndFlash" in command) ended.push(command.EndFlash.play);
      }
      server.send(message);
    });
    server.onMessage((message) => {
      const reply: Reply = JSON.parse(String(message));
      if (typeof reply === "object" && "Started" in reply) {
        started.push(reply.Started.play);
        client.send(JSON.stringify(health)); // A subscription push between Send and its ordered reply.
      }
      client.send(message);
    });
  });

  await putBlueLook(engine, rig.fixture);
  try {
    await openDesk(engine, page);
    const before = await pad(page).boundingBox();
    await point(pad(page), ["pointerdown", 1000], ["pointerup", 1001]);
    await expect(page.getByRole("alert")).toHaveText("The engine's command queue is full.");
    expect(await pad(page).boundingBox(), "#433: the refusal line does not move the pad").toEqual(before);
    await expect(pad(page)).toHaveAttribute("data-state", "idle");
    await rig.frame(200);

    await point(pad(page), ["pointerdown", 2000]);
    await expect(page.getByRole("alert")).toHaveCount(0);
    await rig.frame(200, 255);
    await expect.poll(() => started).toHaveLength(1);
    await point(pad(page), ["pointercancel", 2001]);
    await expect.poll(() => ended).toEqual(started);
    await expect(pad(page)).toHaveAttribute("data-state", "idle");
    await rig.frame(200);
  } finally {
    await removeTestLook(engine);
  }
});

test("#432 an off Blackout and an off pad keep the focus, say why and send nothing", { tag: "@r-why" }, async ({ page, engine, rig }) => {
  const commands: Command[] = [];
  let cut = false;
  let disconnect = async () => {};
  await page.routeWebSocket(`ws://${engine}/api`, (client) => {
    if (cut) return client.close(); // The window stays without its engine until the cut ends.
    const server = client.connectToServer();
    disconnect = async () => { await Promise.all([server.close(), client.close()]); };
    client.onMessage((message) => {
      const request: Request = JSON.parse(String(message));
      if (typeof request === "object" && "Send" in request) commands.push(request.Send.command);
      server.send(message);
    });
  });
  await putBlueLook(engine, rig.fixture);
  try {
    await openDesk(engine, page);
    await expect(pad(page)).toBeEnabled();
    cut = true;
    await disconnect();
    for (const control of [blackout(page), pad(page)]) {
      await expect(control).toHaveAttribute("aria-disabled", "true");
      await expect(control).toHaveAccessibleDescription("Engine not connected");
    }
    const reached = new Set<string>();
    for (let tab = 0; tab < 20 && reached.size < 2; tab++) {
      await page.keyboard.press("Tab");
      const name = await page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? "");
      if (name === "Blackout" || name === "Deep blue") reached.add(name);
    }
    expect([...reached].sort(), "Tab reaches both").toEqual(["Blackout", "Deep blue"]);

    for (const control of [blackout(page), pad(page)]) {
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
    await expect(pad(page)).toHaveAttribute("data-state", "idle");
    expect(commands).toEqual([]);
    expect((await query(engine)).state.plays.filter((play) => play.look === look)).toEqual([]);
    await rig.frame(200);
  } finally {
    await removeTestLook(engine);
  }
});

/** Returns bytes 1 to 6 of `universe` as the frame view draws them. */
const shown = (page: Page, universe: number) =>
  page.getByTestId("frame").evaluate((view, universe) =>
    Array.from({ length: 6 }, (_, at) => Number(view.querySelector(`[data-channel="${universe}/${at + 1}"]`)?.getAttribute("data-value"))), universe);

// The frame view draws the bytes that the output sends (FR5.1, DP5.1, #634). Master is a byte on the wire (DP2.2).
test("the frame view shows the bytes on the wire: a pad press, Master and Blackout", { tag: "@f-frame" }, async ({ page, engine, rig }) => {
  await putBlueLook(engine, rig.fixture);
  try {
    await openDesk(engine, page);
    // The RGB output sends 170 whole pixels: channels 1 to 510. Channel 512 is not on the wire.
    await accepted(engine, { SetChannel: { channel: channel(512), value: 77 } });
    const unsent = page.locator(`[data-channel="${universe}/512"]`);
    await expect(unsent).toHaveAttribute("data-value", "77");
    await expect(unsent).toHaveAttribute("data-sent", "false");
    await expect(page.locator(`[data-channel="${universe}/510"]`)).toHaveAttribute("data-sent", "true");
    await expect(page.getByTestId("frame-lit")).not.toContainText(`${universe}/512`);
    const master = page.getByRole("slider", { name: "Master" });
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
      ["a pad press starts the look", () => point(pad(page), ["pointerdown", 100], ["pointerup", 150]), [200, 0, 255], 255, "100"],
      ["Master at 0 is dark", keys(["Home", "0"]), [0, 0, 0], 0, "0"],
      ["Master at 50% sends 128: one rounding", keys(...["10", "20", "30", "40", "50"].map((percent): [string, string] => ["PageUp", percent])), [100, 0, 128], 128, "50"],
      ["Master at 100% sends 255", keys(["End", "100"]), [200, 0, 255], 255, "100"],
      ["a tapped Blackout is dark", () => point(blackout(page), ["pointerdown", 200], ["pointerup", 201]), [0, 0, 0], 255, "100"],
    ];
    for (const [step, hand, wire, level, percent] of steps) {
      await hand();
      await expect.poll(() => rig.sent()?.slice(0, 3), step).toEqual(wire);
      await expect.poll(async () => (await query(engine)).state.master, step).toBe(level);
      await expect(master, step).toHaveAttribute("aria-valuenow", percent);
      await expect.poll(async () => JSON.stringify(await shown(page, universe)) === JSON.stringify(rig.sent()), `${step}: the screen shows the wire`).toBe(true);
    }
  } finally {
    await accepted(engine, { ReleaseChannel: { channel: channel(512) } });
    await accepted(engine, { SetMaster: { level: 255 } });
    await removeTestLook(engine);
  }
});

// Without its engine, the frame view does not claim a value on the light (FR5.1, P4).
test("the frame view says the engine is not connected when its socket closes", { tag: "@f-frame" }, async ({ page, engine, rig }) => {
  let cut = false;
  let disconnect = async () => {};
  await page.routeWebSocket(`ws://${engine}/api`, (client) => {
    if (cut) return client.close(); // The window stays without its engine until the test ends.
    const server = client.connectToServer();
    disconnect = async () => { await Promise.all([server.close(), client.close()]); };
  });
  await putBlueLook(engine, rig.fixture);
  try {
    await openDesk(engine, page);
    await point(pad(page), ["pointerdown", 100], ["pointerup", 150]);
    await rig.frame(200, 255);
    const lit = page.getByTestId("frame-lit");
    await expect(lit).toContainText("2/3 255");
    cut = true;
    await disconnect();
    await expect(lit).toHaveText(/^Engine not connected\. The last frame it sent: .*2\/3 255/);
  } finally {
    await removeTestLook(engine);
  }
});

// FR2.2: a key step before the engine reports the last one starts from the value sent, so fast steps add up.
test("two Master key steps in one turn add up", { tag: "@f-frame" }, async ({ page, engine }) => {
  try {
    await openDesk(engine, page);
    const master = page.getByRole("slider", { name: "Master" });
    await master.focus();
    await page.keyboard.press("Home");
    await expect(master).toHaveAttribute("aria-valuenow", "0");
    await master.evaluate((fader) => {
      for (let step = 0; step < 2; step++) fader.dispatchEvent(new KeyboardEvent("keydown", { key: "PageUp", bubbles: true }));
    });
    await expect(master).toHaveAttribute("aria-valuenow", "20");
    await expect.poll(async () => (await query(engine)).state.master).toBe(51);
  } finally {
    await accepted(engine, { SetMaster: { level: 255 } });
  }
});
