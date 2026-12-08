import assert from "node:assert/strict";
import { test } from "node:test";
import {
  evaluateMatrixEffect,
  lowerColour,
  lowerColourBytes,
  onePlusSine,
  q32Beats,
  sparkleHash,
} from "../src/engine/effects.js";
import { evaluatePlan, matrixPlan } from "../src/engine/source.js";

const RED = [65_535, 0, 0];
const GREEN = [0, 65_535, 0];
const BLUE = [0, 0, 65_535];
const WHITE = [65_535, 65_535, 65_535];
const P = [128, 0, 128];
const R = [255, 0, 0];
const G = [0, 255, 0];
const B = [0, 0, 255];
const W = [255, 255, 255];
const K = [0, 0, 0];

function plan(pattern, fields = {}) {
  return {
    kind: "matrix",
    width: 4,
    height: 2,
    startChannel: 0,
    pattern,
    measure: 4,
    colours: [RED, BLUE],
    ...fields,
  };
}

function rows(offers) {
  const values = new Map(offers.map(({ channel, value }) => [channel, value]));
  return Array.from({ length: 8 }, (_, cell) =>
    [0, 1, 2].map((lane) => values.get(cell * 3 + lane) ?? null),
  );
}

const waveRows = [
  [0, [R, P, B, P], [R, P, B, P]],
  [1, [P, R, P, B], [P, R, P, B]],
  [2, [B, P, R, P], [B, P, R, P]],
];

for (const [beat, first, second] of waveRows) {
  test(`Wave red/blue hand table at beat ${beat}`, () => {
    assert.deepEqual(
      rows(evaluateMatrixEffect(plan("wave"), { beat })),
      [...first, ...second],
    );
  });
}

test("Wave accepts exact Q32 settings and reports the documented half tie", () => {
  assert.equal(q32Beats(0.5, 1), 0x8000_0000n);
  assert.deepEqual(
    rows(
      evaluateMatrixEffect(
        plan("wave", {
          measure: 3,
          colours: [RED, GREEN, BLUE],
          spread: 0,
          direction: "Right",
        }),
        { beat: 0.5 },
      ),
    ),
    Array.from({ length: 8 }, () => [128, 127, 0]),
  );
});

test("Wave directions, spread zero and measure wrap follow Q32 travel", () => {
  const cases = [
    [
      plan("wave", {
        spread: 100,
        direction: "Left",
        colours: [RED, BLUE],
      }),
      1,
      [P, B, P, R],
    ],
    [
      plan("wave", {
        spread: 0,
        direction: "Right",
        colours: [RED, GREEN, BLUE, WHITE],
      }),
      1,
      [G, G, G, G],
    ],
    [
      plan("wave", {
        spread: 50,
        direction: "Down",
        colours: [RED, GREEN, BLUE, WHITE],
      }),
      0,
      [R, R, R, R, W, W, W, W],
    ],
    [
      plan("wave", {
        spread: 50,
        direction: "Up",
        colours: [RED, GREEN, BLUE, WHITE],
      }),
      0,
      [R, R, R, R, G, G, G, G],
    ],
    [
      plan("wave", {
        spread: 100,
        direction: "Right",
        colours: [RED, BLUE],
      }),
      5,
      [P, R, P, B],
    ],
  ];
  for (const [effect, beat, expected] of cases) {
    const actual = rows(evaluateMatrixEffect(effect, { beat }));
    assert.deepEqual(actual, [
      ...(expected.length === 4 ? [expected, expected].flat() : expected),
    ]);
  }
});

const stripeRows = [
  [0, [R, R, B, B], [R, R, B, B]],
  [1, [B, R, R, B], [B, R, R, B]],
  [2, [B, B, R, R], [B, B, R, R]],
];

for (const [beat, first, second] of stripeRows) {
  test(`Stripes hand table at beat ${beat}`, () => {
    assert.deepEqual(
      rows(
        evaluateMatrixEffect(
          plan("stripes", { size: 2, direction: "Right" }),
          { beat },
        ),
      ),
      [...first, ...second],
    );
  });
}

test("Stripes direction and half-cell movement are exact", () => {
  const cases = [
    [
      { size: 2, direction: "Right" },
      0.5,
      [B, R, R, B],
    ],
    [
      { size: 2, direction: "Left" },
      0,
      [R, B, B, R],
    ],
    [
      { size: 2, direction: "Left" },
      1,
      [B, B, R, R],
    ],
  ];
  for (const [settings, beat, expected] of cases) {
    const actual = rows(
      evaluateMatrixEffect(plan("stripes", settings), { beat }),
    );
    assert.deepEqual(actual, [...expected, ...expected]);
  }
});

const plasmaRows = [
  {
    beat: 0,
    expected: [
      B, [255, 128, 128], B, [128, 128, 0],
      B, [0, 128, 128], B, [128, 128, 255],
    ],
  },
  {
    beat: 1,
    expected: [
      B, [0, 128, 128], G, [0, 128, 128],
      W, [128, 128, 255], B, [128, 128, 255],
    ],
  },
  {
    beat: 2,
    expected: [
      B, [128, 128, 0], B, [255, 128, 128],
      B, [128, 128, 255], B, [0, 128, 128],
    ],
  },
];

for (const row of plasmaRows) {
  test(`Plasma hand table at beat ${row.beat}`, () => {
    assert.deepEqual(
      rows(
        evaluateMatrixEffect(
          plan("plasma", {
            scale: 1,
            colours: [RED, GREEN, BLUE, WHITE],
          }),
          { beat: row.beat },
        ),
      ),
      row.expected,
    );
  });
}

test("Sparkle seed 7 hand tables are deterministic and through is a gap", () => {
  const sparkles = plan("sparkle", {
    seed: 7,
    density: 50,
    rate: 1,
    fade: "On",
    background: "Black",
  });
  assert.deepEqual(
    rows(evaluateMatrixEffect(sparkles, { beat: 0 })),
    [K, K, K, R, K, B, B, B],
  );
  assert.deepEqual(
    rows(evaluateMatrixEffect(sparkles, { beat: 0.5 })),
    [K, K, K, [128, 0, 0], K, [0, 0, 128], [0, 0, 128], [0, 0, 128]],
  );
  assert.deepEqual(
    rows(evaluateMatrixEffect(sparkles, { beat: 2 })),
    [K, R, K, B, B, B, K, K],
  );

  const through = evaluateMatrixEffect(
    { ...sparkles, background: "Through" },
    { beat: 0 },
  );
  assert.deepEqual(
    Array.from({ length: 8 }, (_, index) =>
      through.some(({ channel }) => channel >= index * 3 && channel < index * 3 + 3),
    ),
    [false, false, false, true, false, true, true, true],
  );
});

test("Sparkle rate, fade Off and slot time use beats from the play start", () => {
  const settings = plan("sparkle", {
    seed: 7,
    density: 50,
    rate: 1,
    fade: "Off",
    background: "Black",
  });
  assert.deepEqual(
    rows(evaluateMatrixEffect(settings, { beat: 0.5 })),
    [K, K, K, R, K, B, B, B],
  );
  assert.deepEqual(
    rows(
      evaluateMatrixEffect(
        { ...settings, rate: 2, fade: "On" },
        { beat: 1.25 },
      ),
    ),
    [K, [128, 0, 0], K, [0, 0, 128], [0, 0, 128], [0, 0, 128], K, K],
  );
  assert.deepEqual(
    rows(
      evaluateMatrixEffect(
        { ...settings, measure: 1, fade: "On" },
        { beat: 2 },
      ),
    ),
    [K, R, K, B, B, B, K, K],
  );
});

test("Sparkle uses the documented MurmurHash3 finaliser", () => {
  assert.equal(sparkleHash(7, 0, 0), 0x18c9_aec4);
  assert.equal(sparkleHash(7, 7, 0), 0x16cd_0396);
  assert.equal(sparkleHash(7, 0, 2), 0x1b23_fe5c);
  assert.equal(sparkleHash(7, 7, 2), 0x2ba9_97cb);
});

test("Plasma sine uses the fixed Q16 quarter table", () => {
  assert.equal(onePlusSine(0), 65_536);
  assert.equal(onePlusSine(1 << 30), 131_072);
  assert.equal(onePlusSine(2 ** 31), 65_536);
  assert.equal(onePlusSine(3 << 30), 0);
});

test("RGB, RGBW, CMY and Level lowering keeps documented words and bytes", () => {
  const cases = [
    [RED, "Rgb", [255, 0, 0]],
    [RED, "Rgbw", [255, 0, 0, 0]],
    [RED, "Cmy", [0, 255, 255]],
    [RED, "Level", [255]],
    [[32_768, 0, 32_768], "Rgb", [128, 0, 128]],
    [[32_768, 0, 32_768], "Rgbw", [128, 0, 128, 0]],
    [[32_768, 0, 32_768], "Cmy", [127, 255, 127]],
    [WHITE, "Rgbw", [0, 0, 0, 255]],
  ];
  for (const [colour, kind, expected] of cases) {
    assert.deepEqual(lowerColourBytes(colour, kind), expected);
  }
  assert.deepEqual(lowerColour(WHITE, "Rgbw"), [0, 0, 0, 65_535]);
});

test("matrix wiring maps logical coordinates to snake physical channels", () => {
  const offers = evaluateMatrixEffect(
    plan("stripes", {
      wiring: "snake",
      startChannel: 100,
      size: 2,
      direction: "Right",
    }),
    { beat: 0 },
  );
  const valueAt = (channel) => offers.find((offer) => offer.channel === channel)?.value;

  assert.equal(valueAt(100), 255);
  assert.equal(valueAt(100 + 3 * 3), 0);
  assert.equal(valueAt(100 + 4 * 3), 0);
  assert.equal(valueAt(100 + 7 * 3), 255);
});

test("matrix colour order and explicit cells are applied before offers", () => {
  const offers = evaluateMatrixEffect(
    plan("wave", {
      width: 1,
      height: 1,
      colours: [RED],
      colourOrder: "BGR",
      cells: [
        {
          x: 0,
          y: 0,
          index: 0,
          kind: "Rgb",
          lanes: [40, 41, 42],
        },
      ],
    }),
    { beat: 0 },
  );
  assert.deepEqual(offers, [
    { channel: 40, value: 0 },
    { channel: 41, value: 0 },
    { channel: 42, value: 255 },
  ]);
});

test("RGBW and CMY plans lower each effect colour to their lane kind", () => {
  const rgbw = evaluateMatrixEffect(
    plan("wave", {
      width: 1,
      height: 1,
      cellKind: "Rgbw",
      startChannel: 10,
      colours: [WHITE],
    }),
    { beat: 0 },
  );
  const cmy = evaluateMatrixEffect(
    plan("wave", {
      width: 1,
      height: 1,
      cellKind: "Cmy",
      startChannel: 20,
      colours: [RED],
    }),
    { beat: 0 },
  );
  assert.deepEqual(rgbw, [
    { channel: 10, value: 0 },
    { channel: 11, value: 0 },
    { channel: 12, value: 0 },
    { channel: 13, value: 255 },
  ]);
  assert.deepEqual(cmy, [
    { channel: 20, value: 0 },
    { channel: 21, value: 255 },
    { channel: 22, value: 255 },
  ]);
});

test("duplicate cell channels are refused while a fixed dimmer is emitted once", () => {
  assert.throws(
    () =>
      evaluateMatrixEffect(
        plan("wave", {
          width: 2,
          height: 1,
          colours: [RED],
          cells: [
            { x: 0, y: 0, kind: "Rgb", lanes: [1, 2, 3] },
            { x: 1, y: 0, kind: "Rgb", lanes: [3, 4, 5] },
          ],
        }),
        { beat: 0 },
      ),
    /duplicate.*channel/i,
  );
  const fixed = evaluateMatrixEffect(
    plan("wave", {
      width: 1,
      height: 1,
      colours: [RED],
      fixed: [
        { channel: 90, value: 65_535 },
        { channel: 90, word: 65_535 },
      ],
    }),
    { beat: 0 },
  );
  assert.equal(
    fixed.filter(({ channel }) => channel === 90).length,
    1,
  );
});

test("source matrix integration uses four effects and preserves chase", () => {
  assert.deepEqual(
    evaluatePlan(
      plan("wave", { colours: [RED, BLUE] }),
      { beat: 1, startedBeat: 0 },
    ),
    evaluateMatrixEffect(plan("wave", { colours: [RED, BLUE] }), { beat: 1 }),
  );
  assert.deepEqual(
    matrixPlan({
      width: 4,
      height: 1,
      startChannel: 100,
      pattern: "chase",
      beat: 2,
      speed: 1,
      color: [255, 80, 0],
    }).slice(0, 9),
    [
      { channel: 100, value: 0 },
      { channel: 101, value: 0 },
      { channel: 102, value: 0 },
      { channel: 103, value: 0 },
      { channel: 104, value: 0 },
      { channel: 105, value: 0 },
      { channel: 106, value: 255 },
      { channel: 107, value: 80 },
      { channel: 108, value: 0 },
    ],
  );
});

test("effect settings are bounded and a palette has one to four colours", () => {
  assert.throws(
    () => evaluateMatrixEffect(plan("wave", { spread: 101 }), { beat: 0 }),
    /spread/,
  );
  assert.throws(
    () => evaluateMatrixEffect(plan("sparkle", { density: 0 }), { beat: 0 }),
    /density/,
  );
  assert.throws(
    () => evaluateMatrixEffect(plan("plasma", { colours: [] }), { beat: 0 }),
    /colour/i,
  );
  assert.deepEqual(
    rows(
      evaluateMatrixEffect(
        plan("wave", { colours: [255, 0, 0] }),
        { beat: 0 },
      ),
    ),
    Array.from({ length: 8 }, () => R),
  );
});

test("the effect engine carries all 10,922 allowed cells and refuses larger matrices", () => {
  const atLimit = evaluateMatrixEffect(
    plan("stripes", {
      width: 254,
      height: 43,
      startChannel: 0,
      size: 2,
      colours: [RED, BLUE],
    }),
    { beat: 0 },
  );
  assert.equal(atLimit.length, 10_922 * 3);
  assert.throws(
    () =>
      evaluateMatrixEffect(
        plan("wave", {
          width: 254,
          height: 44,
          startChannel: 0,
        }),
        { beat: 0 },
      ),
    /10,922/,
  );
});
