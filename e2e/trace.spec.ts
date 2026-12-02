import { expect, test } from "@playwright/test";
import { type ChildProcess, spawn } from "node:child_process";
import { createSocket } from "node:dgram";
import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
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

test("the trace writes a pad press, Blackout and an output that goes away, in this order", async () => {
  const folder = mkdtempSync(join(tmpdir(), "trace-"));
  const trace: ChildProcess = spawn(process.execPath, ["scripts/trace-run.mjs", "--engine", ENGINE], {
    env: { ...process.env, BOSSYLIGHTS_DATA_DIR: folder },
    stdio: "ignore",
  });
  const ended = new Promise<number | null>((done) => trace.on("exit", done));
  const lines = () => {
    if (!existsSync(join(folder, "traces"))) return [];
    const files = readdirSync(join(folder, "traces"), { withFileTypes: true }).filter((f) => f.isFile());
    return files.length === 1 ? readFileSync(join(folder, "traces", files[0].name), "utf8").split("\n").filter(Boolean) : [];
  };
  const index = (pattern: RegExp) => lines().findIndex((line) => pattern.test(line));
  const written = (pattern: RegExp) => expect.poll(() => index(pattern), String(pattern)).toBeGreaterThanOrEqual(0);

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
    await written(press);

    // Step 3: Blackout, held on an open connection.
    const desk = await connection();
    try {
      await desk.send({ Blackout: { on: true } });
      await expect.poll(() => bytes).toEqual([0, 0, 0]);
      await written(/ blackout on$/);
      expect(index(press)).toBeLessThan(index(/ blackout on$/));
      await desk.send({ Blackout: { on: false } });
    } finally {
      desk.close();
    }

    // Step 4: the output goes away.
    await accepted({ RemoveOutput: { output } });
    await written(new RegExp(` output ${output} gone$`));
    expect(index(/ blackout on$/)).toBeLessThan(index(new RegExp(` output ${output} gone$`)));
  } finally {
    // Step 5.
    if (play) {
      await accepted({ EndFlash: { play } });
      await accepted({ ReleaseHold: { play } });
    }
    await send(ENGINE, { RemoveLook: { look } });
    if (fixture !== undefined) await accepted({ Unpatch: { fixture } });
    await send(ENGINE, { RemoveOutput: { output } });
    udp.close();
    trace.kill("SIGINT");
  }
  expect(await ended).toBe(0);
  expect(lines().at(-1)).toMatch(/ end stopped$/);
});
