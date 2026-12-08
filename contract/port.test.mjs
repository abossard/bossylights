// The contract of the engine port (docs/design/port.md), one table for every engine behind it:
// the in-browser engine, the Rust engine over its WebSocket, and the Theory Lab.
// Each case sends its commands to a fresh engine, then reads one picture: the frame bytes, Master and Blackout.
// The slice of Phase 3: a pad press starts a look, Master scales it, Blackout, the same value on the wire and the screen.
import assert from "node:assert/strict";
import { createSocket } from "node:dgram";
import { test } from "node:test";
import { ENGINES, client, rust, until } from "./engines.mjs";

const send = (command) => ({ Send: { command } });
const strip = { PatchStrip: { name: "Bar", pixels: 2, color: "Rgb", at: { universe: 1, address: 1 } } };
const look = (look, name, red, green, blue) => ({ PutStep: { look, name, step: { target: { Fixture: { fixture: 1 } }, values: { colour: { red, green, blue } } } } });
const press = (look) => ({ StartLook: { look } });
const master = (level) => ({ SetMaster: { level } });
const blackout = (on) => ({ Blackout: { on } });
const latch = (on) => ({ SetBlackoutLatch: { on } });

/** Every case starts here: a strip of two RGB pixels at 1/1, look 1 red and half green, look 2 blue. */
const SETUP = [strip, look(1, "Red", 0xffff, 0x8000, 0), look(2, "Blue", 0, 0, 0xffff)];
const SETUP_REPLIES = [{ Patched: { fixture: 1 } }, "Accepted", "Accepted"];

/** The marker after the commands: a raw hold on channel 512. One queue: a picture that holds it holds every command before it. */
const MARKER = { SetChannel: { channel: { universe: 1, address: 512 }, value: 77 } };

const RED = [255, 128, 0, 255, 128, 0];
const BLUE = [0, 0, 255, 0, 0, 255];
const DARK = [0, 0, 0, 0, 0, 0];

// [case, commands after the setup, the reply of each, frame bytes 1 to 6, Master, Blackout on the screen]
const CASES = [
  ["nothing plays: every channel at rest", [], [], DARK, 255, false],
  ["a pad press starts its look", [press(1)], ["Started"], RED, 255, false],
  ["Master scales the look, with one rounding", [press(1), master(200)], ["Started", "Accepted"], [200, 100, 0, 200, 100, 0], 200, false],
  ["Master at half", [press(1), master(128)], ["Started", "Accepted"], [128, 64, 0, 128, 64, 0], 128, false],
  ["Master at 0 is dark", [press(1), master(0)], ["Started", "Accepted"], DARK, 0, false],
  ["Blackout hides the look", [press(1), blackout(true)], ["Started", "Accepted"], DARK, 255, true],
  ["Blackout off shows the look again", [press(1), blackout(true), blackout(false)], ["Started", "Accepted", "Accepted"], RED, 255, false],
  ["Master set under Blackout shows when Blackout goes off", [press(1), blackout(true), master(200), blackout(false)], ["Started", "Accepted", "Accepted", "Accepted"], [200, 100, 0, 200, 100, 0], 200, false],
  ["the Blackout latch hides the look", [press(1), latch(true)], ["Started", "Accepted"], DARK, 255, true],
  ["the latest pad press wins", [press(1), press(2)], ["Started", "Started"], BLUE, 255, false],
  ["a press of the first pad again wins again", [press(1), press(2), press(1)], ["Started", "Started", "Started"], RED, 255, false],
  ["a look that does not exist is refused, and nothing changes", [press(1), press(9)], ["Started", "Refused NoSuchLook"], RED, 255, false],
];

/** "Accepted", "Started", "Patched" or "Refused <reason>": play numbers differ between engines. */
const kind = (reply) => (typeof reply === "string" ? reply : "Refused" in reply ? `Refused ${JSON.stringify(reply.Refused.reason).replaceAll('"', "")}` : Object.keys(reply)[0]);

/** The picture that holds every command sent before the marker. */
async function settled(engine) {
  assert.equal(await engine.ask(send(MARKER)), "Accepted");
  let picture;
  await until(async () => {
    picture = (await engine.ask("Query")).Picture;
    return picture.universes[0][511] === 77;
  });
  return picture;
}

for (const [name, start] of Object.entries(ENGINES)) {
  for (const [what, commands, replies, bytes, level, dark] of CASES) {
    test(`${name}: ${what}`, async () => {
      const opened = await start();
      const engine = await client(opened.open);
      try {
        const answers = [];
        for (const command of [...SETUP, ...commands]) answers.push(await engine.ask(send(command)));
        assert.deepEqual(answers.slice(0, SETUP.length), SETUP_REPLIES);
        assert.deepEqual(answers.slice(SETUP.length).map(kind), replies);
        const picture = await settled(engine);
        assert.deepEqual(picture.frame[0].slice(0, 6), bytes, "frame bytes");
        assert.deepEqual(picture.frame[0].slice(6, 511), Array(505).fill(0), "the other channels at rest");
        assert.equal(picture.state.master, level, "Master on the screen");
        assert.equal(picture.state.blackout, dark, "Blackout on the screen");
      } finally {
        engine.close();
        await opened.stop();
      }
    });
  }
}

// The Rust engine sends the frame of the picture to its output: the same bytes on the wire and on the screen.
test("rust: the bytes of a DDP output are the frame bytes of the picture", async () => {
  const udp = createSocket("udp4");
  const packets = [];
  udp.on("message", (packet) => packets.push(packet));
  await new Promise((resolve) => udp.bind(0, "127.0.0.1", resolve));
  const opened = await rust();
  const engine = await client(opened.open);
  try {
    const output = { SetOutput: { output: 1, kind: { Ddp: { address: `127.0.0.1:${udp.address().port}`, color: "Rgb" } }, universes: { first: 1, count: 1 }, rate: "30" } };
    for (const command of [...SETUP, press(1), master(200), output]) await engine.ask(send(command));
    const picture = await settled(engine);
    // A DDP packet: a header of 10 bytes, then the channels from the first. RGB sends whole pixels: 510 channels.
    const sent = () => [...(packets.at(-1)?.subarray(10) ?? [])];
    const shown = picture.frame[0].slice(0, 510);
    await until(() => sent().length === 510 && sent().every((byte, at) => byte === shown[at]));
    assert.deepEqual(sent().slice(0, 6), [200, 100, 0, 200, 100, 0]);
  } finally {
    engine.close();
    await opened.stop();
    udp.close();
  }
});
