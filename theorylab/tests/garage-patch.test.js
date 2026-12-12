import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createGaragePatch } from "../src/data/garage-patch.js";
import { computeFrame } from "../src/engine/frame.js";

const rigRoot = new URL("../../research/rig-viz/", import.meta.url);
const scene = JSON.parse(
  readFileSync(new URL("scene.json", rigRoot), "utf8"),
);
const patch = createGaragePatch(scene, readFixture);

function channel(fixture, offset) {
  const result = fixture.channels.find((candidate) => candidate.offset === offset);
  assert.ok(result, `${fixture.id} offset ${offset}`);
  return result;
}

function readFixture(file) {
  return readFileSync(new URL(file, rigRoot), "utf8");
}

test("coarse and fine pairs preserve complete 16-bit words in computeFrame", () => {
  assert.deepEqual(
    patch.pairs.map(({ id, channels }) => [id, channels]),
    [
      ["hero-pan", [0, 1]],
      ["hero-tilt", [2, 3]],
      ["ball-pan", [30, 31]],
      ["ball-tilt", [32, 33]],
    ],
  );
  for (const pair of patch.pairs) {
    assert.equal(pair.jump, false);
    assert.deepEqual(pair.follows, []);
    assert.deepEqual(pair.channels.length, 2);
  }
  const [pan, tilt] = patch.pairs;
  const frame = computeFrame({
    project: {
      channels: patch.channels,
      pairs: patch.pairs,
      looks: [
        {
          id: "pose",
          plan: {
            kind: "step",
            values: [
              { channel: pan.channels[0], value: 0x92 },
              { channel: pan.channels[1], value: 0x34 },
              { channel: tilt.channels[0], value: 0x67 },
              { channel: tilt.channels[1], value: 0x89 },
            ],
          },
        },
      ],
    },
    performance: {
      master: 255,
      plays: [
        {
          id: "pose-play",
          lookId: "pose",
          rank: "show",
          startedAt: 1,
          startedBeat: 0,
        },
      ],
    },
  });
  assert.deepEqual([frame.values[0], frame.values[1]], [0x92, 0x34]);
  assert.deepEqual([frame.values[2], frame.values[3]], [0x67, 0x89]);
});

test("patch construction is deterministic and rejects overlapped fixture addresses", () => {
  const again = createGaragePatch(scene, readFixture);
  assert.deepEqual(again, patch);
  const copy = structuredClone(scene);
  copy.fixtures[4].address = copy.fixtures[3].address;
  assert.throws(
    () => createGaragePatch(copy, readFixture),
    /Overlapping address/,
  );
});
