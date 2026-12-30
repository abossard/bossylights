// One engine in virtual time with a DDP device and an APC mini mk2, for frames.mjs. No browser and no real device.
import { spawn } from "node:child_process";
import { createSocket } from "node:dgram";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { openMidi } from "../../e2e/controller.ts";
import { isOldPicture, replyInNewWords, requestInOldWords } from "../words/api.mjs";

const UNIVERSES = 5;

/** A DDP device: `frames` has the channels of each frame that it got. */
async function strip() {
  const socket = createSocket({ type: "udp4", recvBufferSize: 4_000_000 });
  await new Promise((bound) => socket.bind(0, "127.0.0.1", bound));
  const frames = [];
  const shown = Buffer.alloc(512 * UNIVERSES);
  socket.on("message", (packet) => {
    if (packet.length < 10 || (packet[0] & 0x06) !== 0) return;
    packet.copy(shown, packet.readUInt32BE(4), 10);
    if (packet[0] & 1) frames.push(Buffer.from(shown));
  });
  return { address: `127.0.0.1:${socket.address().port}`, frames, close: () => socket.close() };
}

/** A connection to the engine, as a window has it. Its requests are answered in turn, and each one fails when the engine ends. */
async function windowAt(address) {
  const socket = new WebSocket(`ws://${address}/api`);
  await new Promise((open, failed) => { socket.onopen = open; socket.onerror = failed; });
  const waiting = [];
  let old = false; // its first picture says if the engine has the words before OLD-WORDS
  socket.onmessage = ({ data }) => {
    const reply = JSON.parse(String(data));
    old ||= isOldPicture(reply);
    if (typeof reply === "string" || !("Changed" in reply)) waiting.shift()?.(old ? replyInNewWords(reply) : reply);
  };
  const ended = new Promise((_, failed) => { socket.onclose = () => failed(new Error("the engine closed the connection")); });
  ended.catch(() => {}); // a window that has no request can close
  const ask = (request) => Promise.race([ended, new Promise((answered) => { waiting.push(answered); socket.send(JSON.stringify(old ? requestInOldWords(request) : request)); })]);
  await ask("Query");
  return { ask, close: () => socket.close() };
}

/** Waits for something that has no answer of its own. */
export const until = async (what, holds) => {
  for (const end = Date.now() + 20_000; !(await holds()); await new Promise((next) => setTimeout(next, 2))) if (Date.now() > end) throw new Error(`waited 20 s for ${what}`);
};

/** Starts `program` on the show that `show` gives for the address of the DDP device. Each function of the desk is one thing that a hand, the time or VirtualDJ does. */
export async function desk(program, show, songData) {
  const [device, midi] = [await strip(), openMidi()];
  let controller;
  const adapters = mkdtempSync(join(tmpdir(), "adapters-"));
  const file = join(adapters, "..", `${adapters.split("/").at(-1)}.bossylights`);
  writeFileSync(file, show(device.address));
  const engine = spawn(program, ["--clock", "virtual", "--listen", "127.0.0.1:0", "--universes", "8", "--fixtures", "crates/rig/tests/definitions", "--show", file, "--midi", "--song-data", songData], {
    stdio: ["ignore", "pipe", "inherit"],
    env: { ...process.env, BOSSYLIGHTS_TEST_ADAPTERS: adapters, BOSSYLIGHTS_TEST_BROADCAST: "127.0.0.1:9", BOSSYLIGHTS_TEST_MIDI: midi.folder },
  });
  process.once("exit", () => engine.kill()); // also after an error
  const gone = new Promise((exit) => engine.once("exit", exit)); // it can end before `close`
  const address = await new Promise((listening, failed) => {
    engine.on("exit", (code) => failed(new Error(`the engine ended with ${code}`)));
    createInterface({ input: engine.stdout }).on("line", (line) => { const found = /listening on http:\/\/(\S+),/.exec(line); if (found) listening(found[1]); });
  });
  const windows = [await windowAt(address), await windowAt(address)];
  const picture = async () => (await windows[0].ask("Query")).Picture;
  midi.adds(async (name, id) => {
    const found = async () => (await picture()).controller.devices.find(({ port }) => port?.name === name && port.id === id);
    await until("the port of the controller", async () => (await found()) !== undefined);
    const { port, profile, state } = await found();
    if (state === "Found") await windows[0].ask({ Change: { edits: [{ Put: { new: 1, is: { Input: { port, profile } } } }] } });
  });
  void midi.plug().then((plugged) => { controller = plugged; });
  await until("the library and the controller", async () => (await picture()).library !== "Reading" && controller !== undefined);

  const times = [];
  const post = async (path, body) => {
    const reply = await fetch(`http://${address}/test/${path}`, { method: "POST", body });
    if (!reply.ok) throw new Error(`${path}: ${await reply.text()}`);
    return reply;
  };
  /** The time goes on. Each frame that the engine sent must be at the device. */
  const advance = async (ms) => {
    for (let left = ms; left > 0; left -= 200) {
      const { outputs } = await (await post("advance", String(Math.min(left, 200)))).json();
      times.push(...outputs.flatMap((output) => output.times));
      await until(`frame ${times.length} at the device`, () => device.frames.length >= times.length);
      if (device.frames.length !== times.length) throw new Error(`the device has ${device.frames.length} frames, the engine sent ${times.length}`);
    }
  };
  /** The engine did what came from the controller: its trace has no answer, so the number of frames says it. A message with no command gives none, and the caller says so. */
  const hand = async (bytes, gives = 1) => {
    const from = device.frames.length;
    controller.send(...bytes);
    await until(`${gives} frames after the MIDI bytes ${bytes}`, () => device.frames.length >= from + gives);
  };
  return {
    device, times, picture, advance, hand,
    /** The show file, as the engine saved it. */
    show: () => readFileSync(file, "utf8"),
    /** Each byte that the engine sent to the controller until now. */
    leds: () => Buffer.from(controller.log.out.join(""), "hex"),
    ask: (request, window = 0) => windows[window].ask(request),
    load: async () => (await (await fetch(`http://${address}/load`)).json()).Load,
    /** The engine time in ms. An advance of 0 ms runs no frame. */
    time: async () => { const { now, outputs } = await (await post("advance", "0")).json(); times.push(...outputs.flatMap((output) => output.times)); return now; },
    os2l: async (values, at) => post(`os2l?time=${at}`, Object.entries(values).map(([trigger, value]) => JSON.stringify({ evt: "subscribed", trigger, value })).join("\n")),
    addFolder: (folder) => post("add-folder", folder),
    close: async () => { windows.forEach((each) => each.close()); engine.kill(); await gone; device.close(); await midi.close(); rmSync(adapters, { recursive: true, force: true }); rmSync(file, { force: true }); },
  };
}
