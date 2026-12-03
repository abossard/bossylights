import { expect, test } from "@playwright/test";
import { type ChildProcess, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createSocket } from "node:dgram";
import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Command, Light, PlayId, Reply } from "../ui/src/engine-api.ts";
import { send } from "./api";
import { ENGINE } from "./ports";

// plans/506.md part 6. Spec files run in parallel against one engine: universe 4, output 13 and
// look 13 are of this file only, and the checks read only the lines of its own output, fixture,
// look and play.
const universe = 4;
const output = 13;
const look = 13;

async function accepted(command: Command) {
  expect(await send(ENGINE, command), JSON.stringify(command)).toBe("Accepted");
}

async function patched(command: Command) {
  const reply = await send(ENGINE, command);
  if (typeof reply !== "object" || !("Patched" in reply)) throw new Error(JSON.stringify(reply));
  return reply.Patched.fixture;
}

async function started(command: Command) {
  const reply = await send(ENGINE, command);
  if (typeof reply !== "object" || !("Started" in reply)) throw new Error(JSON.stringify(reply));
  return reply.Started.play;
}

/** One open connection: a Blackout hold lasts as long as its socket (`engine-core/src/lib.rs:353-358`). */
async function connection() {
  const socket = new WebSocket(`ws://${ENGINE}/api`);
  await new Promise((opened, failed) => {
    socket.onopen = opened;
    socket.onerror = failed;
  });
  const replies: Reply[] = [];
  socket.onmessage = (event) => {
    const data: Reply = JSON.parse(String(event.data));
    if (typeof data === "string" || !("Changed" in data)) replies.push(data);
  };
  return {
    async send(command: Command) {
      const before = replies.length;
      socket.send(JSON.stringify({ Send: { command } }));
      await expect.poll(() => replies.length).toBeGreaterThan(before);
      expect(replies[before], JSON.stringify(command)).toBe("Accepted");
    },
    close: () => socket.close(),
  };
}

test("the trace writes a pad press, Blackout and an output that goes away, in this order", { tag: "@f-trace" }, async () => {
  const folder = mkdtempSync(join(tmpdir(), "trace-"));
  const trace: ChildProcess = spawn(process.execPath, ["scripts/trace-run.mjs", "--engine", ENGINE], {
    env: { ...process.env, BOSSYLIGHTS_DATA_DIR: folder },
    stdio: "ignore",
  });
  const ended = new Promise<number | null>((done) => trace.on("exit", done));
  const file = () => {
    if (!existsSync(join(folder, "traces"))) return undefined;
    const files = readdirSync(join(folder, "traces"), { withFileTypes: true }).filter((f) => f.isFile());
    return files.length === 1 ? join(folder, "traces", files[0].name) : undefined;
  };
  const lines = () => {
    const written = file();
    return written ? readFileSync(written, "utf8").split("\n").filter(Boolean) : [];
  };
  // Other spec files can write lines of their own Blackout: each order check looks after a line.
  const index = (pattern: RegExp, after = -1) => lines().findIndex((line, at) => at > after && pattern.test(line));
  const written = async (pattern: RegExp, after = -1) => {
    await expect.poll(() => index(pattern, after), String(pattern)).toBeGreaterThan(after);
    return index(pattern, after);
  };

  const udp = createSocket("udp4");
  let bytes: number[] = [];
  udp.on("message", (packet) => { bytes = [...packet.subarray(10, 13)]; }); // DDP has a ten-byte header.
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  let fixture: number | undefined;
  let play: PlayId | undefined;
  try {
    // Step 0: the first line says what the trace cannot see; then the start picture.
    await written(/ start engine=/);
    expect(lines()[0]).toMatch(/^\d\d:\d\d:\d\d\.\d{3} frame=- note this trace is a client of the engine\. .* No Mixer bytes: they come with #510$/);

    // Step 1: an output, a 1-pixel RGB strip and a red look.
    await accepted({ SetOutput: {
      output, kind: { Ddp: { address: `127.0.0.1:${udp.address().port}`, color: "Rgb" } },
      universes: { first: universe, count: 1 }, rate: "30",
    } });
    const strip = await patched({ PatchStrip: { name: "Trace pixel", pixels: 1, color: "Rgb", at: { universe, address: 1 } } });
    fixture = strip;
    const values: Light = { intensity: 65535, colour: { red: 65535, green: 0, blue: 0 }, position: null, zoom: null, gobos: [null, null, null] };
    await accepted({ PutStep: { look, name: "Trace red", step: { target: { Fixture: { fixture: strip } }, values } } });
    await expect.poll(() => bytes).toEqual([0, 0, 0]);
    await written(new RegExp(` output ${output} added kind=Ddp\\(address=127\\.0\\.0\\.1:\\d+,color=Rgb\\) universes=${universe}\\+1$`));
    await written(new RegExp(` patch ${strip} added name="Trace pixel" at=u${universe}/1$`));
    await written(new RegExp(` look ${look} saved name="Trace red"$`));

    // Step 2: the pad press of the window.
    const pressed = await started({ StartLook: { look, rank: "Manual" } });
    play = pressed;
    await expect.poll(() => bytes).toEqual([255, 0, 0]);
    const press = new RegExp(` play ${pressed.slot}\\.${pressed.generation} started look=${look} rank=Manual `);
    const pressedAt = await written(press);

    // Step 3: Blackout, held on an open connection.
    let blackoutAt = -1;
    const desk = await connection();
    try {
      await desk.send({ Blackout: { on: true } });
      await expect.poll(() => bytes).toEqual([0, 0, 0]);
      blackoutAt = await written(/ blackout on$/, pressedAt);
      await desk.send({ Blackout: { on: false } });
    } finally {
      desk.close();
    }

    // Step 4: the output goes away.
    await accepted({ RemoveOutput: { output } });
    await written(new RegExp(` output ${output} gone$`), blackoutAt);
  } finally {
    // Step 5: every step runs, also when one before it is refused.
    try {
      if (play) {
        await send(ENGINE, { EndFlash: { play } });
        await send(ENGINE, { ReleaseHold: { play } });
      }
      await send(ENGINE, { RemoveLook: { look } });
      if (fixture !== undefined) await send(ENGINE, { Unpatch: { fixture } });
      await send(ENGINE, { RemoveOutput: { output } });
    } finally {
      udp.close();
      trace.kill("SIGINT");
    }
  }
  expect(await ended).toBe(0);
  expect(lines().at(-1)).toMatch(/ end stopped$/);
  // The test has no window and no page: the trace text is its evidence on the proof page (#499).
  await test.info().attach("evidence", { path: file()!, contentType: "text/plain" });
});

// #455: with no version check, a socket of another program can answer. Its message that is not JSON
// ends the trace with the failure line of plans/506.md part 7, not a raw stack. No engine is needed.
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
