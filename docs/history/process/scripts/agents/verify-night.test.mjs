import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createSocket } from "node:dgram";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { test } from "node:test";
import { ddpRow, inspectPress, rowMismatch, transition } from "./night-journey.mjs";

// 3waylabs DDP field table: version 1 + PUSH, seq 3, RGBW/8, display 1,
// offset 0, length 512. One RGBW blue pixel followed by zeroes.
const packet = Buffer.concat([Buffer.from("41031b010000000002000000ff00", "hex"), Buffer.alloc(508)]);
const changed = (at, value) => { const copy = Buffer.from(packet); copy[at] = value; return copy; };

for (const [name, bytes, error] of [
  ["known 80-pixel row", packet, null],
  ["no PUSH", changed(0, 0x40), /flags/],
  ["wrong display", changed(3, 0xfe), /display/],
  ["wrong colour type", changed(2, 0x0b), /RGBW/],
  ["nonzero offset", changed(7, 4), /offset/],
  ["declared length differs", changed(9, 4), /length/],
  ["truncated payload", packet.subarray(0, -1), /length/],
  ["complete packet but a partial row", Buffer.from("41031b010000000000040000ff00", "hex"), /row/],
  ["unpatched address moves", changed(330, 1), /address 321/],
  ["reserved sequence bits", changed(1, 0x13), /sequence/],
  ["extra bytes", Buffer.concat([packet, Buffer.from([0])]), /length/],
]) test(`DDP: ${name}`, () => {
  if (error) assert.throws(() => ddpRow(bytes), error);
  else assert.deepEqual(ddpRow(bytes), Buffer.concat([Buffer.from([0, 0, 255, 0]), Buffer.alloc(316)]));
});

const blue = Buffer.from("0000ff00".repeat(80), "hex");
const dark = Buffer.alloc(320);
for (const [name, bytes, channel] of [
  ["all blue", blue, null],
  ["first pixel wrong", Buffer.concat([Buffer.alloc(4), blue.subarray(4)]), 3],
  ["last pixel wrong", Buffer.concat([blue.subarray(0, 316), Buffer.alloc(4)]), 319],
]) test(`hand table: ${name}`, () => assert.equal(rowMismatch(bytes, true)?.channel ?? null, channel));

const frame = (ms, row) => ({ unixNs: String(BigInt(ms) * 1_000_000n), row });
for (const [name, old, next, frames, want] of [
  ["old frames then transition", false, true, [frame(9, dark), frame(11, dark), frame(13, blue)], { latencyMs: 3, oldFrames: 1 }],
  ["no colour leak", false, false, [frame(9, dark), frame(12, dark)], { latencyMs: null, oldFrames: 0 }],
  ["stale blue", false, true, [frame(9, blue), frame(11, dark)], null],
  ["missing capture", false, false, [], null],
  ["no packet after input", false, false, [frame(9, dark)], null],
  ["sub-millisecond transition has no timed sample", false, true, [frame(9, dark), frame(10, blue), frame(11, blue)], { latencyMs: null, oldFrames: 0 }],
  ["colour leak despite eventual darkness", false, false, [frame(11, blue), frame(12, dark)], /channel 3/],
  ["wrong byte despite eventual blue", false, true, [frame(11, packet.subarray(10, 330)), frame(12, blue)], /channel 7/],
  ["transient revert after blue", false, true, [frame(11, blue), frame(12, dark)], /channel 3/],
]) test(`ordered evidence: ${name}`, () => {
  const compare = () => transition(frames, 10, old, next);
  if (want instanceof RegExp) assert.throws(compare, want);
  else assert.deepEqual(compare(), want);
});

for (const [name, before, next, frames, expired, expected] of [
  ["wire stays dark", false, true, [frame(9, dark), frame(11, dark)], true, /channel 3: expected 255, got 0/],
  ["wire stays lit", true, false, [frame(9, blue), frame(11, blue)], true, /channel 3: expected 0, got 255/],
  ["wire may still change", false, true, [frame(9, dark), frame(11, dark)], false, null],
  ["witness stops before press", false, true, [frame(9, dark)], true, { name: "NoEvidence" }],
  ["no baseline before press", false, true, [frame(11, dark)], true, { name: "NoEvidence" }],
  ["transition with both witnesses", false, true, [frame(9, dark), frame(11, blue)], true, { latencyMs: 1, oldFrames: 0 }],
]) test(`press evidence: ${name}`, () => {
  const inspect = () => inspectPress(frames, 10, before, next, expired);
  if (expected instanceof RegExp) assert.throws(inspect, (error) => error.name === "Error" && expected.test(error.message));
  else if (expected?.name) assert.throws(inspect, expected);
  else assert.deepEqual(inspect(), expected);
});

test("the separate receiver keeps the bytes and clocks from a real datagram", { timeout: 5000 }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "night-witness-"));
  const path = join(dir, "capture.jsonl");
  const child = spawn("python3", [new URL("night-witness.py", import.meta.url).pathname, path], { stdio: ["ignore", "pipe", "inherit"] });
  const exited = once(child, "exit");
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const sender = createSocket("udp4");
  try {
    const { port } = JSON.parse((await lines.next()).value);
    const sent = BigInt(Date.now()) * 1_000_000n;
    await new Promise((resolve, reject) => sender.send(packet, port, "127.0.0.1", (error) => error ? reject(error) : resolve()));
    const capture = JSON.parse((await lines.next()).value);
    assert.equal(capture.hex, packet.toString("hex"));
    assert.ok(BigInt(capture.unixNs) >= sent);
    assert.ok(BigInt(capture.steadyNs) > 0n);
    assert.deepEqual(JSON.parse(await readFile(path, "utf8")), capture);
  } finally {
    sender.close();
    child.kill();
    await exited;
    await rm(dir, { recursive: true });
  }
});
