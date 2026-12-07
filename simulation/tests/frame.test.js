import assert from "node:assert/strict";
import { test } from "node:test";
import { computeFrame } from "../src/engine/frame.js";

function state(overrides = {}) {
  return {
    performance: {
      beat: 0,
      master: 255,
      blackout: { latched: false, holders: [] },
      identify: { active: false, channels: [] },
      modifiers: [],
      manualOffers: [],
      plays: [],
      ...overrides.performance,
    },
    project: {
      channels: [
        {
          channel: 0,
          name: "Dimmer",
          rest: 0,
          dark: 0,
          tie: "latest",
          jump: false,
          follows: ["master", "blackout"],
          pair: null,
        },
        {
          channel: 1,
          name: "Red",
          rest: 10,
          dark: 0,
          tie: "latest",
          jump: false,
          follows: ["blackout"],
          pair: null,
        },
        {
          channel: 2,
          name: "Wheel",
          rest: 0,
          dark: 0,
          tie: "highest",
          jump: true,
          follows: ["master", "blackout"],
          pair: null,
        },
      ],
      pairs: [],
      looks: [],
      matrices: [],
      ...overrides.project,
    },
  };
}

test("rank is resolved per channel, not per look", () => {
  const frame = computeFrame(
    state({
      project: {
        looks: [
          {
            id: "auto",
            plan: {
              kind: "step",
              values: [
                { channel: 0, value: 80 },
                { channel: 1, value: 120 },
              ],
            },
          },
          {
            id: "hand",
            plan: { kind: "step", values: [{ channel: 0, value: 230 }] },
          },
        ],
      },
      performance: {
        plays: [
          {
            id: "auto-play",
            lookId: "auto",
            rank: "autopilot",
            startedAt: 1,
            startedBeat: 0,
          },
          {
            id: "hand-play",
            lookId: "hand",
            rank: "manual",
            startedAt: 2,
            startedBeat: 0,
          },
        ],
      },
    }),
  );
  assert.equal(frame.values[0], 230);
  assert.equal(frame.values[1], 120);
});

test("Master and Blackout touch only channels that follow them", () => {
  const half = computeFrame(
    state({
      performance: {
        master: 128,
        manualOffers: [
          { source: "fader", rank: "manual", startedAt: 1, channel: 0, value: 200 },
          { source: "fader", rank: "manual", startedAt: 1, channel: 1, value: 200 },
        ],
      },
    }),
  );
  assert.equal(half.values[0], 100);
  assert.equal(half.values[1], 200);

  const dark = computeFrame(
    state({
      performance: {
        blackout: { latched: true, holders: [] },
        manualOffers: [
          { source: "fader", rank: "manual", startedAt: 1, channel: 0, value: 200 },
          { source: "fader", rank: "manual", startedAt: 1, channel: 1, value: 200 },
          { source: "fader", rank: "manual", startedAt: 1, channel: 2, value: 200 },
        ],
      },
    }),
  );
  assert.deepEqual([dark.values[0], dark.values[1], dark.values[2]], [0, 0, 0]);
});

test("Blackout comes after Identify", () => {
  const identified = state({
    performance: {
      master: 1,
      identify: { active: true, channels: [0] },
    },
  });
  assert.equal(computeFrame(identified).values[0], 255);
  identified.performance.blackout.latched = true;
  assert.equal(computeFrame(identified).values[0], 0);
});

test("a paired coarse/fine word is mixed and scaled as one value", () => {
  const paired = state({
    project: {
      channels: [
        {
          channel: 10,
          name: "Pan coarse",
          rest: 0,
          dark: 0,
          tie: "latest",
          jump: false,
          follows: ["master"],
          pair: "pan",
        },
        {
          channel: 11,
          name: "Pan fine",
          rest: 0,
          dark: 0,
          tie: "latest",
          jump: false,
          follows: ["master"],
          pair: "pan",
        },
      ],
      pairs: [
        {
          id: "pan",
          channels: [10, 11],
          dark: 0,
          follows: ["master"],
          jump: false,
          tie: "latest",
        },
      ],
      looks: [
        {
          id: "pan-look",
          plan: {
            kind: "step",
            values: [
              { channel: 10, value: 0x12 },
              { channel: 11, value: 0x9a },
            ],
          },
        },
      ],
    },
    performance: {
      master: 128,
      plays: [
        {
          id: "play",
          lookId: "pan-look",
          rank: "manual",
          startedAt: 1,
          startedBeat: 0,
        },
      ],
    },
  });
  const frame = computeFrame(paired);
  assert.deepEqual([frame.values[10], frame.values[11]], [0x09, 0x56]);
});

test("a raw fine hold replaces only the fine byte of the paired winner", () => {
  const paired = state({
    project: {
      channels: [
        {
          channel: 10,
          rest: 0,
          dark: 0,
          tie: "latest",
          jump: false,
          follows: [],
          pair: "pan",
        },
        {
          channel: 11,
          rest: 0,
          dark: 0,
          tie: "latest",
          jump: false,
          follows: [],
          pair: "pan",
        },
      ],
      pairs: [
        {
          id: "pan",
          channels: [10, 11],
          rest: 0,
          dark: 0,
          follows: [],
          jump: false,
          tie: "latest",
        },
      ],
      looks: [
        {
          id: "pan-look",
          plan: {
            kind: "step",
            values: [
              { channel: 10, value: 0x12 },
              { channel: 11, value: 0x34 },
            ],
          },
        },
      ],
    },
    performance: {
      plays: [
        {
          id: "show",
          lookId: "pan-look",
          rank: "show",
          startedAt: 1,
          startedBeat: 0,
        },
      ],
      manualOffers: [
        {
          source: "console-fine",
          rank: "manual",
          startedAt: 2,
          channel: 11,
          value: 0x9a,
        },
      ],
    },
  });
  assert.deepEqual(
    [computeFrame(paired).values[10], computeFrame(paired).values[11]],
    [0x12, 0x9a],
  );
});

test("rest is shown when no source offers a channel", () => {
  const frame = computeFrame(state());
  assert.deepEqual([frame.values[0], frame.values[1]], [0, 10]);
});
