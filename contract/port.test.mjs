// The contract of the engine port (docs/design/port.md), one table for every engine behind it:
// the in-browser engine and the Rust engine over its WebSocket.
// Each case sends its commands to a fresh engine, then reads one picture: the frame bytes, Master and Blackout.
// The slice of Phase 3: a pad press starts a look, Master scales it, Blackout, the same value on the wire and the screen.
import assert from "node:assert/strict";
import { createSocket } from "node:dgram";
import { test } from "node:test";
import { ENGINES, client, rust, until } from "./engines.mjs";
import { SETUP, SETUP_REPLIES, kind, send, settled } from "./slice.mjs";

const press = (look) => ({ StartLook: { look } });
const master = (level) => ({ SetMaster: { level } });
const blackout = (on) => ({ Blackout: { on } });
const latch = (on) => ({ SetBlackoutLatch: { on } });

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
        assert.equal(picture.frame[0][511], dark ? 0 : 77, "the marker: a raw hold on a channel no light uses is dark under Blackout");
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
