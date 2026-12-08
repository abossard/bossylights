// Any list of slice commands must give the same reply kinds, frame bytes, Master and Blackout
// on the in-browser engine and the Rust engine (docs/design/slice.md). The slice model gives these values.
// The lists in `slice-sequences.json` run first. `crates/browser-engine/tests/slice.rs` replays them with proptest.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import fc from "fast-check";
import { ENGINES, browser } from "./engines.mjs";
import { play, slice } from "./slice.mjs";

const SEQUENCES = JSON.parse(readFileSync(new URL("./slice-sequences.json", import.meta.url), "utf8"));

/** One slice command. It is a pad press of look 1, 2 or 9 (no such look), Master, the Blackout hold or the latch. */
const command = fc.oneof(
  fc.constantFrom(1, 2, 9).map((look) => ({ StartLook: { look } })),
  fc.integer({ min: 0, max: 255 }).map((level) => ({ SetMaster: { level } })),
  fc.boolean().map((on) => ({ Blackout: { on } })),
  fc.boolean().map((on) => ({ SetBlackoutLatch: { on } })),
);
const commands = fc.array(command, { maxLength: 12 });

/** Checks that each engine of `engines` shows what the slice model gives after `commands`. */
async function agree(engines, commands) {
  const model = slice(commands);
  for (const [name, start] of Object.entries(engines)) assert.deepEqual(await play(start, commands), model, name);
}

// Each entry is [engines, generated runs]. The Rust engine starts a process for each run, so it gets fewer runs.
const runs = [
  [ENGINES, 30],
  [{ browser }, 300],
];
for (const [engines, numRuns] of runs) {
  test(`${Object.keys(engines).join(", ")}: any slice command list gives the bytes of the slice model`, async () => {
    const examples = SEQUENCES.map((sequence) => [sequence.commands]);
    await fc.assert(fc.asyncProperty(commands, (list) => agree(engines, list)), { numRuns, examples });
  });
}
