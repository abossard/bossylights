import assert from "node:assert/strict";
import { test } from "node:test";
import { validFrame } from "../src/stage/desk-frames.js";
import { frameUniverses } from "../src/stage/universes.js";

const bytes = (fill) => Array(512).fill(fill);
const frame = (patch) => ({ type: "frame", source: "fable", universe: 2, data: bytes(0), ...patch });

const desks = [
  { name: "a full frame", frame: frame({}), valid: true },
  { name: "the highest byte", frame: frame({ data: bytes(255) }), valid: true },
  { name: "another type", frame: frame({ type: "hello" }), valid: false },
  { name: "no source", frame: frame({ source: "" }), valid: false },
  { name: "universe 0", frame: frame({ universe: 0 }), valid: false },
  { name: "a broken universe", frame: frame({ universe: 1.5 }), valid: false },
  { name: "511 bytes", frame: frame({ data: bytes(0).slice(1) }), valid: false },
  { name: "a byte above 255", frame: frame({ data: [256, ...bytes(0).slice(1)] }), valid: false },
  { name: "a negative byte", frame: frame({ data: [-1, ...bytes(0).slice(1)] }), valid: false },
  { name: "no frame", frame: undefined, valid: false },
];

for (const row of desks) {
  test(`desk frame: ${row.name}`, () => {
    assert.equal(validFrame(row.frame), row.valid);
  });
}

const universes = [
  { name: "universe 1, address 1", channel: 0, universe: 1, index: 0 },
  { name: "universe 1, address 512", channel: 511, universe: 1, index: 511 },
  { name: "universe 2, address 1: LED Matrix line 1 red", channel: 512, universe: 2, index: 0 },
  { name: "universe 5, address 320", channel: 2_367, universe: 5, index: 319 },
];

for (const row of universes) {
  test(`stage bytes: ${row.name}`, () => {
    const map = frameUniverses({ values: { [row.channel]: 200 } }, [1, 2, 3, 4, 5]);
    assert.equal(map.get(row.universe)[row.index], 200);
    assert.equal([...map.values()].reduce((sum, u) => sum + u.reduce((a, b) => a + b, 0), 0), 200);
  });
}
