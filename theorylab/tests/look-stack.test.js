import assert from "node:assert/strict";
import { test } from "node:test";
import { computeFrame } from "../src/engine/frame.js";
import {
  buildContributionRows,
  findCurvePeak,
  getAfterMixModifiers,
  removeLookChannelTarget,
  replaceLookChannelValue,
} from "../src/engine/look-stack.js";

function state({ offers = [], winner = null, channel, performance, looks } = {}) {
  const basePerformance = {
    master: 255,
    blackout: { latched: false, holders: [] },
    identify: { active: false, channels: [] },
    modifiers: [],
    plays: [],
    ...performance,
  };
  return {
    project: {
      channels: [
        {
          channel: channel ?? 0,
          rest: 0,
          dark: 0,
          tie: "latest",
          jump: false,
          follows: ["master", "blackout"],
          pair: null,
        },
      ],
      pairs: [],
      looks: looks ?? [],
      cues: [],
    },
    performance: basePerformance,
    frame: {
      values: { [channel ?? 0]: winner?.value ?? 0 },
      winners: { [channel ?? 0]: winner },
      offers,
      blackout:
        basePerformance.blackout.latched ||
        basePerformance.blackout.holders.length > 0,
    },
  };
}

test("masked offers stay visible and the sampled winner controls status", () => {
  const warmup = {
    channel: 0,
    value: 64,
    rank: "show",
    source: "play-warmup",
    offerKey: "play-warmup",
    startedAt: 0,
    look: "warmup",
  };
  const boost = {
    channel: 0,
    value: 192,
    rank: "manual",
    source: "play-boost",
    offerKey: "play-boost",
    startedAt: 2,
    look: "boost",
  };
  const gap = {
    channel: 0,
    value: null,
    rank: "show",
    source: "play-gap",
    offerKey: "play-gap",
    startedAt: 3,
    look: "gap",
  };
  const next = state({
    offers: [warmup, boost, gap],
    winner: warmup,
    looks: [
      { id: "warmup", name: "Warmup Base", kind: "step", plan: { kind: "step", values: [] } },
      { id: "boost", name: "Red Boost", kind: "step", plan: { kind: "step", values: [] } },
      { id: "gap", name: "Gap cue", kind: "sequence", plan: { kind: "sequence", curves: [] } },
    ],
    performance: {
      plays: [
        { id: "play-warmup", cueId: "cue-warmup" },
      ],
    },
  });
  next.project.cues = [{ id: "cue-warmup", name: "Warmup" }];

  const rows = buildContributionRows(next, 0);
  const warmupRow = rows.find((row) => row.lookId === "warmup");
  const boostRow = rows.find((row) => row.lookId === "boost");
  const gapRow = rows.find((row) => row.lookId === "gap");

  assert.equal(warmupRow.name, "Warmup");
  assert.equal(warmupRow.result, "Winning");
  assert.equal(boostRow.offeredValue, 192);
  assert.equal(boostRow.result, "Overridden");
  assert.match(boostRow.reason, /sampled frame/i);
  assert.equal(gapRow.result, "Overridden");
  assert.match(gapRow.reason, /gap/i);
});

test("a real sampled manual mask leaves the cue value observable", () => {
  const next = state({
    looks: [
      {
        id: "build",
        name: "Build Base",
        kind: "step",
        plan: { kind: "step", values: [{ channel: 0, value: 96 }] },
      },
      {
        id: "boost",
        name: "Red Boost",
        kind: "step",
        plan: { kind: "step", values: [{ channel: 0, value: 192 }] },
      },
    ],
    performance: {
      beat: 4,
      plays: [
        {
          id: "build-play",
          cueId: "build-cue",
          lookId: "build",
          rank: "show",
          startedAt: 2,
          startedBeat: 4,
        },
        {
          id: "boost-play",
          lookId: "boost",
          rank: "manual",
          startedAt: 3,
          startedBeat: 4,
        },
      ],
    },
  });
  next.project.cues = [{ id: "build-cue", name: "Build" }];
  next.frame = computeFrame(next);

  const rows = buildContributionRows(next, 0);
  const build = rows.find((row) => row.lookId === "build");
  const boost = rows.find((row) => row.lookId === "boost");
  assert.equal(next.frame.values[0], 192);
  assert.equal(build.name, "Build");
  assert.equal(build.offeredValue, 96);
  assert.equal(build.result, "Overridden");
  assert.match(build.reason, /manual outranks show/i);
  assert.equal(boost.result, "Winning");
});

test("equal-rank reasons use the channel tie rule without selecting again", () => {
  const near = {
    channel: 0,
    value: 10,
    rank: "show",
    source: "near",
    offerKey: "near",
    startedAt: 1,
  };
  const far = {
    ...near,
    value: 220,
    source: "far",
    offerKey: "far",
  };
  const next = state({ offers: [near, far], winner: far });
  next.project.channels[0].tie = "highest";

  const rows = buildContributionRows(next, 0);
  assert.equal(rows.find((row) => row.offer === near).reason,
    "Same rank; greatest distance from dark wins.");
  assert.equal(rows.find((row) => row.offer === far).reason,
    "Same rank; greatest distance from dark wins.");
});

for (const [tie, secondStart, winningSource, reason] of [
  ["latest", 10, "first", "Same rank and start; first collected offer wins."],
  ["highest", 10, "first", "Equal distance and start; first collected offer wins."],
  ["highest", 11, "second", "Equal distance; latest start wins."],
]) {
  test(`${tie} explains the sampled tie with starts 10 and ${secondStart}`, () => {
    const looks = [
      { id: "first", plan: { kind: "step", values: [{ channel: 0, value: 20 }] } },
      { id: "second", plan: { kind: "step", values: [{ channel: 0, value: 44 }] } },
    ];
    const next = state({
      looks,
      performance: {
        plays: looks.map(({ id }, index) => ({
          id,
          lookId: id,
          rank: "show",
          startedAt: index === 0 ? 10 : secondStart,
        })),
      },
    });
    Object.assign(next.project.channels[0], { dark: 32, tie });
    next.frame = computeFrame(next);

    assert.equal(next.frame.winners[0].source, winningSource);
    for (const row of buildContributionRows(next, 0)) {
      assert.equal(row.result, row.lookId === winningSource ? "Winning" : "Overridden");
      assert.equal(row.reason, reason);
    }
  });
}

test("after-mix rows only appear when an active followed modifier matters", () => {
  const next = state({
    winner: { channel: 0, value: 100, rank: "show", source: "look" },
    performance: {
      master: 128,
      modifiers: [
        { id: "wash-level", name: "Wash level", level: 255 },
        { id: "unfollowed", name: "Unfollowed", level: 0 },
      ],
    },
  });
  assert.deepEqual(getAfterMixModifiers(next, 0), [
    { id: "master", name: "Master", detail: "128 / 255", paired: false },
  ]);

  next.frame.blackout = true;
  assert.deepEqual(
    getAfterMixModifiers(next, 0).map(({ id }) => id),
    ["master", "blackout"],
  );

  next.project.channels[0].jump = true;
  assert.deepEqual(
    getAfterMixModifiers(next, 0).map(({ id }) => id),
    ["blackout"],
  );
});

test("a paired offer is shown once with its word and sampled-byte winner", () => {
  const coarse = {
    channel: 10,
    value: 0x12,
    rank: "show",
    source: "mover-play",
    offerKey: "mover-play",
    startedAt: 4,
    look: "mover-sweep",
  };
  const fine = { ...coarse, channel: 11, value: 0x34 };
  const wordWinner = {
    ...coarse,
    channel: "hero-pan",
    value: 0x1234,
  };
  const next = state({
    channel: 10,
    offers: [coarse, fine],
    winner: wordWinner,
    looks: [
      {
        id: "mover-sweep",
        name: "Mover Sweep",
        kind: "sequence",
        plan: { kind: "sequence", curves: [] },
      },
    ],
  });
  next.project.channels = [
    { channel: 10, pair: "hero-pan", rest: 0, dark: 0, follows: [] },
    { channel: 11, pair: "hero-pan", rest: 0, dark: 0, follows: [] },
  ];
  next.project.pairs = [
    {
      id: "hero-pan",
      channels: [10, 11],
      rest: 0,
      dark: 0,
      tie: "latest",
      follows: [],
    },
  ];

  const [row] = buildContributionRows(next, 10);
  assert.equal(row.result, "Winning");
  assert.equal(row.offeredValue, 0x12);
  assert.equal(row.wordValue, 0x1234);
  assert.equal(row.paired, true);
});

test("paired raw hold masks only the selected byte after the word mix", () => {
  const pairOffer = {
    channel: 10,
    value: 0x12,
    rank: "show",
    source: "mover-play",
    offerKey: "mover-play",
    startedAt: 1,
    look: "mover-sweep",
  };
  const fineOffer = { ...pairOffer, channel: 11, value: 0x34 };
  const hold = {
    channel: 10,
    value: 0x90,
    rank: "manual",
    source: "console",
    offerKey: "console",
    startedAt: 2,
    rawHold: true,
  };
  const next = state({
    channel: 10,
    offers: [pairOffer, fineOffer, hold],
    winner: hold,
  });
  next.project.channels = [
    { channel: 10, pair: "hero-pan", rest: 0, dark: 0, follows: [] },
    { channel: 11, pair: "hero-pan", rest: 0, dark: 0, follows: [] },
  ];
  next.project.pairs = [
    {
      id: "hero-pan",
      channels: [10, 11],
      rest: 0,
      dark: 0,
      tie: "latest",
      follows: [],
    },
  ];

  const rows = buildContributionRows(next, 10);
  const authored = rows.find((row) => row.offer === pairOffer);
  const raw = rows.find((row) => row.offer === hold);
  assert.equal(authored.result, "Overridden");
  assert.match(authored.reason, /raw hold/i);
  assert.equal(raw.result, "Winning");
  assert.match(raw.reason, /raw hold/i);
});

test("look target edits preserve every other authored value", () => {
  const look = {
    plan: {
      kind: "step",
      values: [
        { channel: 1, value: 11, metadata: "keep" },
        { channel: 2, value: 22 },
      ],
    },
  };
  assert.deepEqual(replaceLookChannelValue(look, 1, 240), [
    { channel: 1, value: 240, metadata: "keep" },
    { channel: 2, value: 22 },
  ]);
  assert.deepEqual(replaceLookChannelValue(look, 9, 90), [
    { channel: 1, value: 11, metadata: "keep" },
    { channel: 2, value: 22 },
    { channel: 9, value: 90 },
  ]);
  assert.deepEqual(removeLookChannelTarget(look, 1), [
    { channel: 2, value: 22 },
  ]);
});

test("Mover Sweep exposes its real peak knot, not a graph control", () => {
  const look = {
    plan: {
      kind: "sequence",
      curves: [
        {
          name: "Pan sweep peak",
          word: true,
          channels: [10, 11],
          knots: [
            { atBeat: 0, value: 0x2800, curve: "linear" },
            { atBeat: 16, value: 0xd800, curve: "linear" },
            { atBeat: 32, value: 0x2800, curve: "hold" },
          ],
        },
      ],
    },
  };
  const peak = findCurvePeak(look, [11, 10]);
  assert.equal(peak.curveIndex, 0);
  assert.equal(peak.knotIndex, 1);
  assert.equal(peak.knot.value, 0xd800);

  look.plan.curves[0].knots[1].value = 1;
  const lowered = findCurvePeak(look, [10, 11]);
  assert.equal(lowered.knotIndex, 1);
  assert.equal(lowered.knot.value, 1);
});
