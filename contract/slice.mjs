// This file holds the slice of Phase 3 as the contract suites send it (docs/design/slice.md).
// It has the setup, the marker and the slice model. The slice model gives what every engine must show after a list of slice commands.
// `contract/slice-sequences.json` holds command lists that the fast-check and the proptest suites both replay.
import assert from "node:assert/strict";
import { client, until } from "./engines.mjs";

export const send = (command) => ({ Send: { command } });
const strip = { PatchStrip: { name: "Bar", pixels: 2, color: "Rgb", at: { universe: 1, address: 1 } } };
const look = (look, name, red, green, blue) => ({ PutStep: { look, name, step: { target: { Fixture: { fixture: 1 } }, values: { colour: { red, green, blue } } } } });

/** The setup that every case starts with. It has a strip of two RGB pixels at 1/1, look 1 (red and half green) and look 2 (blue). */
export const SETUP = [strip, look(1, "Red", 0xffff, 0x8000, 0), look(2, "Blue", 0, 0, 0xffff)];
export const SETUP_REPLIES = [{ Patched: { fixture: 1 } }, "Accepted", "Accepted"];

/** The marker that follows the commands. It is a raw hold on channel 512. All commands use one queue, so a picture with the marker also holds every command before it. */
const MARKER = { SetChannel: { channel: { universe: 1, address: 512 }, value: 77 } };

/** The kind of a reply: "Accepted", "Started", "Patched" or "Refused <reason>". Play numbers differ between engines, so the kind leaves them out. */
export const kind = (reply) => (typeof reply === "string" ? reply : "Refused" in reply ? `Refused ${JSON.stringify(reply.Refused.reason).replaceAll('"', "")}` : Object.keys(reply)[0]);

/** Returns the picture that holds every command sent before the marker. */
export async function settled(engine) {
  assert.equal(await engine.ask(send(MARKER)), "Accepted");
  let picture;
  await until(async () => {
    picture = (await engine.ask("Query")).Picture;
    return picture.universes[0][511] === 77;
  });
  return picture;
}

/** The bytes of one pixel for each look in the setup. */
const PIXELS = { 1: [255, 128, 0], 2: [0, 0, 255] };

/**
 * The slice model. It gives the reply kinds, the frame bytes 1 to 6, Master and Blackout after `commands`.
 * The latest pad press wins. Master scales the bytes with one rounding. Blackout makes the output dark and keeps the pad press and Master.
 */
export function slice(commands) {
  let pressed, master = 255, held = false, latched = false;
  const replies = commands.map((command) => {
    const [name, body] = Object.entries(command)[0];
    if (name === "StartLook") {
      if (!PIXELS[body.look]) return "Refused NoSuchLook";
      pressed = body.look;
      return "Started";
    }
    if (name === "SetMaster") master = body.level;
    if (name === "Blackout") held = body.on;
    if (name === "SetBlackoutLatch") latched = body.on;
    return "Accepted";
  });
  const dark = held || latched;
  const pixel = dark || !pressed ? [0, 0, 0] : PIXELS[pressed].map((byte) => Math.round((byte * master) / 255));
  return { replies, bytes: [...pixel, ...pixel], master, dark };
}

/** Returns what one engine shows after the setup and `commands`, read in the form that the slice model gives. */
export async function play(start, commands) {
  const opened = await start();
  const engine = await client(opened.open);
  try {
    const answers = [];
    for (const command of [...SETUP, ...commands]) answers.push(await engine.ask(send(command)));
    assert.deepEqual(answers.slice(0, SETUP.length), SETUP_REPLIES);
    const picture = await settled(engine);
    const frame = picture.frame[0];
    assert.deepEqual(frame.slice(6, 511), Array(505).fill(0), "the other channels at rest");
    assert.equal(frame[511], picture.state.blackout ? 0 : 77, "the marker: a raw hold on a channel no light uses is dark under Blackout");
    return { replies: answers.slice(SETUP.length).map(kind), bytes: frame.slice(0, 6), master: picture.state.master, dark: picture.state.blackout };
  } finally {
    engine.close();
    await opened.stop();
  }
}
