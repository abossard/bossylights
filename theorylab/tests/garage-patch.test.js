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

function row(id) {
  return patch.fixtures.find((fixture) => fixture.id === id);
}

function channel(fixture, offset) {
  const result = fixture.channels.find((candidate) => candidate.offset === offset);
  assert.ok(result, `${fixture.id} offset ${offset}`);
  return result;
}

function readFixture(file) {
  return readFileSync(new URL(file, rigRoot), "utf8");
}

test("the real garage source produces all models, rows and global addresses", () => {
  assert.deepEqual(
    patch.fixtures.map((fixture) => fixture.id),
    [
      "hero",
      "hazer",
      "thunder",
      "ball",
      "frost",
      "strip1",
      "strip2",
      "strip3",
      "strip4",
    ],
  );
  assert.deepEqual(
    patch.fixtures.slice(0, 5).map((fixture) => fixture.channels.length),
    [23, 2, 4, 49, 7],
  );
  assert.deepEqual(
    patch.fixtures.slice(5).map((fixture) => fixture.channels.length),
    [320, 320, 320, 320],
  );
  assert.equal(patch.channels.length, 1_365);
  assert.equal(patch.channelCount, 2_560);
  assert.deepEqual(row("hero").pose.position, [-0.94, 2.58, -3.4]);
  assert.equal(row("hero").mode, "23 Channel");
  assert.equal(row("hero").model, "Hero Spot Wash 140 2in1 RGBW+W");
  assert.equal(row("frost").address, 81);
  assert.equal(row("frost").channelStart, 80);
  assert.equal(row("frost").channels.at(-1).channel, 86);
  assert.equal(row("strip4").channelStart, 2_048);
  assert.equal(row("strip4").channels.at(-1).channel, 2_367);
});

test("canonical RGBW row rules identify LED Matrix line 1 pixel 1 as global zero-based 512", () => {
  const red = channel(row("strip1"), 0);
  assert.equal(red.channel, 512);
  assert.equal(red.address, 1);
  assert.equal(red.universe, 2);
  assert.equal(red.pixel, 0);
  assert.equal(red.type, "red");
  assert.equal(red.fixture, "LED Matrix line 1");
  assert.deepEqual(
    row("strip1").channels.slice(0, 4).map(({ pixel, type }) => ({
      pixel,
      type,
    })),
    [
      { pixel: 0, type: "red" },
      { pixel: 0, type: "green" },
      { pixel: 0, type: "blue" },
      { pixel: 0, type: "white" },
    ],
  );
  for (const [fixtureIndex, fixture] of patch.fixtures.slice(5).entries()) {
    assert.equal(fixture.pixels, 80);
    assert.equal(fixture.channelStart, (fixtureIndex + 1) * 512);
    assert.equal(fixture.channels.at(-1).pixel, 79);
    assert.equal(fixture.channels.at(-1).type, "white");
  }
});

test("selected modes resolve the demo controls and QXF metadata", () => {
  assert.deepEqual(
    ["hero", "hazer", "thunder", "ball", "frost"].map((id) =>
      row(id).channels.map(({ name }) => name),
    ).map((names) => names.length),
    [23, 2, 4, 49, 7],
  );
  for (const [id, offsets] of [
    ["hero", [13, 15, 16, 17, 18]],
    ["ball", [5, 7, 46]],
    ["thunder", [0]],
    ["hazer", [0]],
    ["frost", [0, 1, 2, 3, 4]],
  ]) {
    const fixture = row(id);
    for (const offset of offsets) {
      const rule = channel(fixture, offset);
      assert.equal(rule.rest, 0);
      assert.equal(rule.dark, 0);
      assert.equal(rule.channel, fixture.channelStart + offset);
      assert.ok("capabilities" in rule);
      assert.ok("preset" in rule);
    }
  }
  assert.equal(channel(row("hero"), 0).type, "pan-coarse");
  assert.equal(channel(row("hero"), 1).type, "pan-fine");
  assert.equal(channel(row("ball"), 7).type, "red");
  assert.equal(channel(row("frost"), 6).type, "frost");
  assert.deepEqual(channel(row("hazer"), 0).follows, []);
  assert.deepEqual(channel(row("thunder"), 0).follows, [
    "master",
    "blackout",
  ]);
});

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
