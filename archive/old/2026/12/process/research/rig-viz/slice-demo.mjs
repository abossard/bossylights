// This script plays the slice of Phase 3 in the garage (docs/design/slice.md).
// It sends the same pad presses, Master and Blackout to the in-browser engine and to the Rust engine.
// The garage shows three sources: the frame of each engine's picture, and the DDP bytes that the Rust engine sends on the wire.
//
// Start the garage first with `node research/rig-viz/server.mjs`. Then, from the repository root, run
// `npm run build:wasm && cargo build -p engine-server && node research/rig-viz/slice-demo.mjs`.
// Open http://127.0.0.1:7477/ and pick a source. Each step prints its bytes. Press Ctrl-C to end the script.
// With STEP_MS=enter, each line on the input plays the next step. Use this for a review at your own pace.
import { createSocket } from "node:dgram";
import { createInterface } from "node:readline";
import { browser, client, rust } from "../../contract/engines.mjs";
import { kind, send } from "../../contract/slice.mjs";

const RELAY = `ws://127.0.0.1:${process.env.RIG_PORT || 7477}/dmx`;
const UNIVERSES = 5;
/** The four ceiling strips of `scene.json`. They are 80 RGBW pixels at address 1 of universes 2 to 5. */
const ROWS = [2, 3, 4, 5];
const BY_HAND = process.env.STEP_MS === "enter";
const STEP_MS = BY_HAND ? 600 : Number(process.env.STEP_MS || 1500);
const lines = BY_HAND ? createInterface({ input: process.stdin })[Symbol.asyncIterator]() : undefined;

const strip = (universe) => ({ PatchStrip: { name: `Row ${universe - 1}`, pixels: 80, color: "Rgbw", at: { universe, address: 1 } } });
const rows = { SetGroup: { name: "Rows", members: ROWS.map((_, at) => ({ Fixture: { fixture: at + 1 } })) } };
const look = (look, name, red, green, blue) => ({ PutStep: { look, name, step: { target: { Group: { group: "Rows" } }, values: { colour: { red, green, blue } } } } });
const SETUP = [...ROWS.map(strip), rows, look(1, "Warm", 0xffff, 0x8000, 0), look(2, "Blue", 0, 0x2000, 0xffff)];

// Each entry is [what the hand does, the command]. The script plays this slice again and again.
const SCRIPT = [
  ["pad press: Warm", { StartLook: { look: 1 } }],
  ["Master 50%: 128", { SetMaster: { level: 128 } }],
  ["Master 100%: 255", { SetMaster: { level: 255 } }],
  ["Blackout held", { Blackout: { on: true } }],
  ["Blackout let go", { Blackout: { on: false } }],
  ["pad press: Blue, the latest press wins", { StartLook: { look: 2 } }],
  ["Master 20%: 51", { SetMaster: { level: 51 } }],
  ["Blackout latch on", { SetBlackoutLatch: { on: true } }],
  ["Master 100% under Blackout: still dark", { SetMaster: { level: 255 } }],
  ["Blackout latch off: Blue at Master 100%", { SetBlackoutLatch: { on: false } }],
  ["pad press: no such look, refused, nothing changes", { StartLook: { look: 9 } }],
];

const relay = new WebSocket(RELAY);
await new Promise((opened, failed) => {
  relay.onopen = opened;
  relay.onerror = () => failed(new Error(`no garage at ${RELAY}: start node research/rig-viz/server.mjs first`));
});
const show = (source, universe, data) => relay.send(JSON.stringify({ type: "frame", source, universe, data: [...data] }));

// The wire is the DDP output of the Rust engine to this port. A packet has 10 header bytes, and the offset is at byte 4.
// The channels follow the header. The offset counts from channel 1 of the first universe of the output, with 512 channels in each universe.
const udp = createSocket("udp4");
const wire = new Map(ROWS.map((universe) => [universe, new Uint8Array(512)]));
let wireSent = 0;
udp.on("message", (packet) => {
  const offset = packet.readUInt32BE(4);
  packet.subarray(10).forEach((byte, at) => {
    const channel = offset + at;
    wire.get(ROWS[0] + Math.floor(channel / 512))?.set([byte], channel % 512);
  });
  // A frame can need more than one packet. Only the last packet of a frame has the push flag (bit 0 of byte 0).
  if ((packet[0] & 0x01) === 0) return;
  // The garage relay passes at most 44 universes a second for each source: send 4 universes at most 10 times a second.
  if (Date.now() - wireSent < 100) return;
  wireSent = Date.now();
  for (const [universe, data] of wire) show("BossyLights wire (Rust DDP)", universe, data);
});
await new Promise((bound) => udp.bind(0, "127.0.0.1", bound));

// The Rust engine is a child process. It stops when this script ends, also on Ctrl-C or an error.
const engines = {};
process.on("exit", () => void engines["BossyLights Rust"]?.stop());
process.on("SIGINT", () => process.exit(0));
try {
  engines["BossyLights Rust"] = await rust(UNIVERSES);
  engines["BossyLights browser"] = browser(UNIVERSES);
  await play();
  process.exit(0);
} catch (error) {
  console.error(error);
  process.exit(1);
}

/** Sets up both engines. Then it plays the script until the input ends (STEP_MS=enter) or until Ctrl-C. */
async function play() {
  const clients = {};
  for (const [name, opened] of Object.entries(engines)) clients[name] = await client(opened.open);
  const output = { SetOutput: { output: 1, kind: { Ddp: { address: `127.0.0.1:${udp.address().port}`, color: "Rgbw" } }, universes: { first: 2, count: 4 }, rate: "30" } };
  for (const [name, engine] of Object.entries(clients)) {
    for (const command of SETUP) {
      const reply = kind(await engine.ask(send(command)));
      if (reply.startsWith("Refused")) throw new Error(`${name}: ${JSON.stringify(command)}: ${reply}`);
    }
  }
  console.log("DDP output:", kind(await clients["BossyLights Rust"].ask(send(output))));

  // The garage gets the last frame of the picture of each engine 10 times a second, as a live source does.
  const latest = new Map();
  setInterval(() => {
    for (const [name, frame] of latest) for (const universe of ROWS) show(name, universe, frame[universe - 1]);
  }, 100);

  for (let at = 0; ; at = (at + 1) % SCRIPT.length) {
    if (lines && (await lines.next()).done) return;
    const [what, command] = SCRIPT[at];
    const line = [what.padEnd(48)];
    const replies = {};
    for (const [name, engine] of Object.entries(clients)) replies[name] = kind(await engine.ask(send(command)));
    // The Rust engine answers a Query with its last painted picture. It paints at least twice a beat.
    await new Promise((wait) => setTimeout(wait, 600));
    for (const [name, engine] of Object.entries(clients)) {
      const picture = (await engine.ask("Query")).Picture;
      latest.set(name, picture.frame);
      line.push(`${name.split(" ")[1]} ${replies[name]} [${picture.frame[1].slice(0, 4).join(" ")}]`);
    }
    console.log(line.join("  "));
    await new Promise((wait) => setTimeout(wait, STEP_MS - 600));
  }
}
