import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { differences } from "./differences.mjs";

const run = () => ({ frames: [0, 1, 2].map((n) => Buffer.alloc(1024, n)), times: [0, 25, 50], leds: [1, 2], answers: [["PlaySong", "Done"], [{ StopLook: { play: 1 } }, "Done"]], parts: [{ part: "the show", frame: 0 }, { part: "a tap", frame: 2 }] });
const changed = (change) => { const now = run(); change(now); return now; };

// [what, the new engine, the line that the lead reads]
const cases = [
  ["equal engines", run(), []],
  ["1 DMX value", changed(({ frames }) => { frames[2][512 + 20] += 1; }), ["frame 2 at 50 ms (a tap): 2/21 was 2, now 3"]],
  ["the time of a frame", changed(({ times }) => { times[1] = 26; }), ["frame 1 (the show): time 25 ms, now 26 ms"]],
  ["a missing frame", changed(({ frames, times }) => { frames.pop(); times.pop(); }), ["3 frames of the old engine, 2 of the new one"]],
  ["an LED", changed(({ leds }) => { leds[1] = 3; }), ["the LEDs differ"]],
  ["an answer", changed(({ answers }) => { answers[1][1] = { Refused: { reason: "Locked" } }; }), ['answer 1 differs: [{"StopLook":{"play":1}},"Done"] now [{"StopLook":{"play":1}},{"Refused":{"reason":"Locked"}}]']],
  ["the old and the new form of a request", changed(({ answers }) => { answers[0][0] = { ReplaySong: {} }; }), []],
];

for (const [what, now, lines] of cases) test(`the comparison of 2 engines: ${what}`, () => assert.deepEqual(differences(run(), now), lines));

/** Channel 2/21 can go from 2 to 0 in the part "a tap". */
const allowing = () => { const old = run(); old.parts[1].allowed = { channel: 512 + 20, was: 2, now: 0 }; return old; };
const other = (frame, at, value) => changed(({ frames }) => { frames[2][512 + 20] = 0; frames[frame][at] = value; });
for (const [what, now, lines] of [
  ["it occurs", other(2, 512 + 20, 0), []],
  ["a second channel changes too", other(2, 7, 9), ["frame 2 at 50 ms (a tap): 1/8 was 2, now 9"]],
  ["it occurs in another part too", other(1, 512 + 20, 0), ["frame 1 at 25 ms (the show): 2/21 was 1, now 0"]],
  ["another value", other(2, 512 + 20, 1), ["frame 2 at 50 ms (a tap): 2/21 was 2, now 1", "a tap: 2/21 never went from 2 to 0"]],
  ["it does not occur", run(), ["a tap: 2/21 never went from 2 to 0"]],
]) test(`an allowed difference: ${what}`, () => assert.deepEqual(differences(allowing(), now), lines));

/** An engine that ends at the first request of a window, as after a panic. */
const BROKEN = `#!${process.execPath}
const { createHash } = require("node:crypto");
const server = require("node:http").createServer();
server.on("upgrade", ({ headers }, socket) => {
  const key = createHash("sha1").update(headers["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64");
  socket.write("HTTP/1.1 101 Switching Protocols\\r\\nUpgrade: websocket\\r\\nConnection: Upgrade\\r\\nSec-WebSocket-Accept: " + key + "\\r\\n\\r\\n");
  socket.on("data", () => process.exit(101));
});
server.listen(0, "127.0.0.1", () => console.log("listening on http://127.0.0.1:" + server.address().port + ", "));
`;

test("the comparison of 2 engines ends with an error when an engine ends", () => {
  const folder = mkdtempSync(join(tmpdir(), "d-"));
  try {
    const engine = join(folder, "engine.cjs");
    writeFileSync(engine, BROKEN, { mode: 0o755 });
    const start = `import { desk } from ${JSON.stringify(new URL("desk.mjs", import.meta.url).href)}; await desk(${JSON.stringify(engine)}, () => "", "");`;
    // the limit only ends a run that hangs
    const { signal, status, stderr } = spawnSync(process.execPath, ["--input-type=module", "-e", start], { encoding: "utf8", timeout: 20_000, env: { ...process.env, TMPDIR: folder } });
    assert.deepEqual({ signal, status }, { signal: null, status: 1 }, stderr);
    assert.match(stderr, /^Error: .*\bengine\b/m);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
