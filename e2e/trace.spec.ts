import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createSocket } from "node:dgram";
import { EventEmitter } from "node:events";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Command, Reply } from "../ui/src/engine-api.ts";
import { query, send } from "./api";
import { LEDS } from "./controller";
import { expect, test } from "./engine";
import { programmerOf, showFader, useLayout } from "./layout";
import { afterEmitted, afterFrames } from "./settled";
import { openTrace } from "./trace";

// docs/history/process/plans/506.md part 6. Each test has its own engine. The checks read only the lines of
// this test's output, fixture, cue stack and play.
// STEP-REMOVE: the test records its cue in the UI, and presses the button of the cue stack in Execute.
// LED Matrix line 3 of the garage rig is at 4/1 to 4/320. The trace pixel goes to the free address 4/321.
const universe = 4;
const address = 321;
const output = 13;
/** Record gives the first cue stack the look number 1. */
const look = 1;

async function accepted(engine: string, command: Command) {
  expect(await send(engine, command), JSON.stringify(command)).toBe("Accepted");
}

async function patched(engine: string, command: Command) {
  const reply = await send(engine, command);
  if (typeof reply !== "object" || !("Patched" in reply)) throw new Error(JSON.stringify(reply));
  return reply.Patched.fixture;
}

/** One open connection: a Blackout hold lasts as long as its socket (`engine-core/src/lib.rs:353-358`). */
async function connection(engine: string) {
  const socket = new WebSocket(`ws://${engine}/api`);
  await new Promise((opened, failed) => {
    socket.onopen = opened;
    socket.onerror = failed;
  });
  const replies: Reply[] = [];
  const replied = new EventEmitter();
  socket.onmessage = (event) => {
    const data: Reply = JSON.parse(String(event.data));
    if (typeof data === "string" || !("Changed" in data)) {
      replies.push(data);
      replied.emit("reply");
    }
  };
  return {
    async send(command: Command) {
      const before = replies.length;
      socket.send(JSON.stringify({ Send: { command } }));
      await afterEmitted(replied, "reply", () => replies.length).toBeGreaterThan(before);
      expect(replies[before], JSON.stringify(command)).toBe("Accepted");
    },
    close: () => socket.close(),
  };
}

test("the trace writes the press of a cue stack button, Blackout and an output that goes away, in this order", { tag: ["@f-trace", "@STEP-REMOVE"] }, async ({ page, engine }) => {
  const trace = openTrace(engine);
  const { lines, written } = trace;

  const udp = createSocket("udp4");
  let bytes: number[] = [];
  udp.on("message", (packet) => { bytes = [...packet.subarray(10 + address - 1, 10 + address + 2)]; }); // DDP has a ten-byte header.
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  let fixture: number | undefined;
  let ended: number | null = null;
  try {
    // Step 0: the first line says what the trace cannot see; then the start picture.
    await written(/ start engine=/);
    expect(lines()[0]).toMatch(/^\d\d:\d\d:\d\d\.\d{3} frame=- note this trace is a client of the engine\. .* No Mixer bytes: they come with #510$/);

    // Step 1: an output, a 1-pixel RGB strip and a red cue. In the programmer, a tap on the strip and Red at 100%. The strip has no dimmer channel
    // and the cue has no intensity, so Red 100% gives 255 (A 19). Record stores the cue in "Cue stack 1", and the cue stack starts.
    await accepted(engine, { SetOutput: {
      output, kind: { Ddp: { address: `127.0.0.1:${udp.address().port}`, color: "Rgb" } },
      universes: { first: universe, count: 1 }, rate: "30",
    } });
    const strip = await patched(engine, { PatchStrip: { name: "Trace pixel", pixels: 1, color: "Rgb", at: { universe, address } } });
    fixture = strip;
    await afterEmitted(udp, "message", () => bytes).toEqual([0, 0, 0]);
    await page.goto(`/?engine=ws://${engine}/api`);
    await useLayout(page, "Programmer");
    const programmer = programmerOf(page);
    const pixel = programmer.getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: "Trace pixel", exact: true });
    await pixel.click();
    await expect(pixel).toHaveAttribute("aria-pressed", "true");
    await showFader(programmer.page(), "Red");
    const red = programmer.getByRole("slider", { name: "Red", exact: true });
    await red.focus();
    await red.press("End");
    await expect(red).toHaveAttribute("aria-valuenow", "100");
    await afterEmitted(udp, "message", () => bytes).toEqual([255, 0, 0]);
    await programmer.getByRole("button", { name: "Record", exact: true }).click();
    await useLayout(page, "Show");
    const button = page.getByRole("region", { name: "Execute", exact: true }).getByRole("button", { name: /^Cue stack 1\b/ });
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await afterEmitted(udp, "message", () => bytes).toEqual([255, 0, 0]);
    await written(new RegExp(` output ${output} added kind=Ddp\\(address=127\\.0\\.0\\.1:\\d+,color=Rgb\\) universes=${universe}\\+1$`));
    await written(new RegExp(` patch ${strip} added name="Trace pixel" at=u${universe}/${address}$`));
    const savedAt = await written(new RegExp(` look ${look} saved name="Cue stack 1"$`));

    // Step 2: the press of the button in the window. A first press stops the cue stack, and a second press starts it.
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "false");
    await afterEmitted(udp, "message", () => bytes).toEqual([0, 0, 0]);
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await afterEmitted(udp, "message", () => bytes).toEqual([255, 0, 0]);
    const plays = (await query(engine)).state.plays.filter((play) => play.look === look);
    expect(plays).toHaveLength(1);
    const pressed = plays[0].play;
    const press = new RegExp(` play ${pressed.slot}\\.${pressed.generation} started look=${look} priority=Normal `);
    const pressedAt = await written(press, savedAt);

    // Step 3: Blackout, held on an open connection.
    let blackoutAt = -1;
    const desk = await connection(engine);
    try {
      await desk.send({ Blackout: { on: true } });
      await afterEmitted(udp, "message", () => bytes).toEqual([0, 0, 0]);
      blackoutAt = await written(/ blackout on$/, pressedAt);
      await desk.send({ Blackout: { on: false } });
    } finally {
      desk.close();
    }

    // Step 4: the output goes away.
    await accepted(engine, { RemoveOutput: { output } });
    await written(new RegExp(` output ${output} gone$`), blackoutAt);
  } finally {
    // Step 5: every step runs, also when one before it is refused.
    try {
      if (fixture !== undefined) await send(engine, { Unpatch: { fixture } });
      await send(engine, { RemoveOutput: { output } });
    } finally {
      udp.close();
      ended = await trace.stop();
    }
  }
  expect(ended).toBe(0);
  expect(lines().at(-1)).toMatch(/ end stopped$/);
});

test.describe("with the real-time clock", () => {
  test.use({ clockMode: "real" });

  // In virtual time the test of the controller (`exec-grid.spec.ts`) checks the exact number of the first DMX frame. In real time a frame at the device has no number.
  // Thus the number in the trace is after the engine frame before the move, and not after the engine frame of an answer that comes later.
  test("the trace follows a move of the fader 9 of the APC mini mk2 to the DMX output", { tag: ["@f-trace", "@APC-MINI"] }, async ({ engine, network, frames, midi }) => {
    const device = await network.plug("Strip");
    const expectBytes = (bytes: number[]) => afterFrames(frames.log, () => device.last()?.channels.slice(address - 1, address + 2)).toEqual(bytes);
    await accepted(engine, { SetOutput: { output, kind: { Ddp: { address: device.address, color: "Rgb" } }, universes: { first: universe, count: 1 }, rate: "30" } });
    const fixture = await patched(engine, { PatchStrip: { name: "Trace pixel", pixels: 1, color: "Rgb", at: { universe, address } } });
    expect(await send(engine, { SetColour: { target: { Fixture: { fixture } }, red: 65535, green: 0, blue: 0 } })).toHaveProperty("Grabbed");
    await expectBytes([255, 0, 0]);
    const controller = await midi.plug();
    await afterEmitted(controller.leds, "led", controller.told).toBe(LEDS);
    const trace = openTrace(engine);
    try {
      await trace.written(/ start engine=/);
      const before = (await query(engine)).state.frame;
      // From the top the fader sends 126 first and never 127.
      controller.move(9, 126, 64);
      await expectBytes([129, 0, 0]);
      const at = await trace.written(/ midi in b03840 /);
      const dmx = / midi in b03840 control="Fader 9" command=SetMaster\(level=129\) dmx=(\d+)$/.exec(trace.lines()[at])?.[1];
      expect(Number(dmx), trace.lines()[at]).toBeGreaterThan(before);
      expect(Number(dmx), trace.lines()[at]).toBeLessThanOrEqual((await query(engine)).state.frame);
    } finally {
      expect(await trace.stop()).toBe(0);
    }
  });
});

// #455: with no version check, a socket of another program can answer. Its message that is not JSON
// ends the trace with the failure line of docs/history/process/plans/506.md part 7, not a raw stack. No engine is needed.
test("the trace ends with a failure line for a socket that sends what is not JSON", { tag: "@f-trace" }, async () => {
  const sockets: Socket[] = [];
  const other = createServer((_, answer) => answer.writeHead(404).end());
  // RFC 6455: the handshake answer, then one unmasked text frame "not json".
  other.on("upgrade", (ask, socket: Socket) => {
    sockets.push(socket);
    const accept = createHash("sha1").update(`${ask.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    const text = Buffer.from("not json");
    socket.write(Buffer.concat([Buffer.from([0x81, text.length]), text]));
  });
  await new Promise<void>((listening) => other.listen(0, "127.0.0.1", listening));
  const address = other.address();
  const port = typeof address === "object" && address ? address.port : 0;
  const folder = mkdtempSync(join(tmpdir(), "trace-"));
  try {
    const trace = spawn(process.execPath, ["scripts/trace-run.mjs", "--engine", `127.0.0.1:${port}`], {
      env: { ...process.env, BOSSYLIGHTS_DATA_DIR: folder },
      stdio: "ignore",
    });
    expect(await new Promise<number | null>((done) => trace.on("exit", done))).toBe(1);
    const [name] = readdirSync(join(folder, "traces"));
    const lines = readFileSync(join(folder, "traces", name), "utf8").split("\n").filter(Boolean);
    expect(lines.at(-1)).toMatch(/ frame=- end the trace failed: SyntaxError: /);
  } finally {
    for (const socket of sockets) socket.destroy();
    await new Promise((closed) => other.close(closed));
  }
});
