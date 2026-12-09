
// "Sodium and steel": 10-minute busking demo show for a 5 x 12 x 2.6 m garage.
// Two core colours carry the show: sodium amber and cold steel. Deep cobalt and UV stay inside the breakdown.
// Discrete hero optics change only in dark Move-In-Black windows so wheels and gobos never scroll live.
// The four 80-pixel ceiling lines act as one 80 x 4 2D surface (line 0..3 = front to back).
// The spot draws paths in room metres: x across (-2.5..2.5), y up, z from the door (-6) to the front (6).

import scene from "../../../research/rig-viz/scene.json" with { type: "json" };

const TAU = Math.PI * 2;
const PIXELS = 80;
const LINES = 4;

const SODIUM = [255, 108, 10, 0];
const EMBER = [255, 48, 0, 0];
const STEEL = [24, 86, 195, 68];
const ICE = [14, 52, 145, 155];
const DEEP = [0, 12, 138, 0];

const WHEEL_WHITE = 0;
const WHEEL_ORANGE = 32;
const WHEEL_LIGHT_BLUE = 104;

const STATIC_GOBO_DOTS = 44;
const ROT_GOBO_STEEL = 22;
const ROT_GOBO_SODIUM = 42;
const ROT_GOBO_BREAKUP = 52;
const ROT_GOBO_SHARDS = 62;
const ROT_GOBO_BREAKUP_SHAKE = 122;

const DISCRETE = new Set([
  "hero:6",
  "hero:7",
  "hero:8",
  "hero:9",
  "hero:12",
  "hero:14",
  "thunder:1",
  "ball:6",
  "frost:5",
]);

const mix = (a, b, f) => a + (b - a) * f;
const smooth = (f) => f * f * (3 - 2 * f);
const clamp01 = (f) => Math.max(0, Math.min(1, f));
const byte = (v) => Math.max(0, Math.min(255, Math.round(v)));
const word = (fraction) => Math.round(clamp01(fraction) * 65_535);
const scale = (colour, level) => colour.map((c) => c * level);
const add = (a, b) => a.map((c, i) => c + b[i]);
const blend = (a, b, f) => a.map((c, i) => mix(c, b[i], f));
const ramp = (t, start, end) => smooth(clamp01((t - start) / (end - start)));
const band = (t, inStart, inEnd, outStart, outEnd) =>
  ramp(t, inStart, inEnd) * (1 - ramp(t, outStart, outEnd));
const osc = (cycles) => 0.5 + 0.5 * Math.sin(TAU * cycles);

const surface = (line, pixel) => {
  const u = pixel / (PIXELS - 1);
  const v = line / (LINES - 1);
  const cx = Math.abs(u - 0.5) * 2;
  return { u, v, cx };
};

// Integrate a linear frequency ramp from f0 to f1 over span beats to prevent phase aliasing.
const chirpCycles = (t, span, f0, f1) => {
  const clamped = Math.max(0, Math.min(t, span));
  return f0 * clamped + 0.5 * (f1 - f0) * clamped * (clamped / span);
};

const hash = (a, b) => {
  let n = Math.imul(a + 374761393, 668265263) ^ Math.imul(b + 1274126177, 2246822519);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
};

const sparkle = (line, pixel, t) => {
  const h1 = hash(line, pixel);
  if (h1 < 0.86) return 0;
  const h2 = hash(line + 19, pixel + 97);
  const period = 24 + 16 * h2;
  const glow = Math.pow(osc(t / period + h2), 4);
  return glow * (0.45 + 0.55 * ((h1 - 0.86) / 0.14));
};

const HERO = scene.fixtures.find((f) => f.id === "hero").position;
const PAN_DEGREES = 540;
const TILT_DEGREES = 190;
const DOOR = -5.95;

// Pan and tilt (0..1) that point the ceiling mover at a room point.
// Tilt counts from straight down. `turn` adds whole pan turns, so a path that passes
// behind the mover keeps one continuous branch.
const aim = ([x, y, z], turn = 0) => {
  const dx = x - HERO[0];
  const dz = z - HERO[2];
  const pan = Math.atan2(-dx, dz) + turn * TAU;
  const tilt = Math.atan2(Math.hypot(dx, dz), HERO[1] - y);
  return {
    pan: 0.5 + (pan * 180) / Math.PI / PAN_DEGREES,
    tilt: 0.5 + (tilt * 180) / Math.PI / TILT_DEGREES,
  };
};
const along = (a, b, f) => a.map((c, i) => mix(c, b[i], f));
// The spot closes for a gobo change: dark from `at` - 2 to `at` + 2 beats.
const changeInBlack = (t, at) => 1 - band(t, at - 5, at - 2, at + 2, at + 5);

const blinderEnvelope = (t, hits, decay) => {
  let level = 0;
  for (const [hitBeat, weight] of hits) {
    const dt = t - hitBeat;
    if (dt >= 0 && dt < decay) {
      const x = 1 - dt / decay;
      level = Math.max(level, weight * x * x);
    }
  }
  return level;
};

// The spot circles the floor in Peak. Rise marks its first point in black.
const peakPoint = (t, reach) => [
  1.9 * reach * Math.sin((TAU * t) / 24),
  0,
  -0.6 + 2.1 * reach * Math.cos((TAU * t) / 24),
];

const DARK = {
  hero: {
    ...aim([0, 1.25, DOOR]),
    spot: 0,
    wheel: WHEEL_WHITE,
    gobo: 0,
    wheelGobo: 0,
    rotation: 0,
    focus: 140,
    prism: 0,
    wash: 0,
    rgbw: [0, 0, 0, 0],
  },
  hazer: [0, 0],
  uv: 0,
  ball: { pan: 0.5, tilt: 0.42, master: 0, leds: () => [0, 0, 0, 0] },
  frost: [0, 0, 0, 0, 0, 0, 0],
  strips: () => [0, 0, 0, 0],
};

export const PHRASES = [
  {
    id: "doors",
    name: "Doors",
    bars: 16,
    morphBeats: 16,
    look: (t) => {
      const open = ramp(t, 0, 56);
      // The gobo opens on the garage door, slides down it and walks out over the floor.
      const onDoor = [0.35 * Math.sin((TAU * t) / 64), 1.25, DOOR];
      const offDoor = ramp(t, 32, 48);
      const out = ramp(t, 44, 64);
      const point = along(along(onDoor, [0.2, 0, -5.2], offDoor), [0.4, 0, -1.5], out);
      return {
        ...DARK,
        hero: {
          ...DARK.hero,
          ...aim(point),
          // Keep spot dark for beats 0..8 while orange wheel and gobo index from DARK.
          spot: Math.round(120 * ramp(t, 8, 56)),
          wheel: WHEEL_ORANGE,
          wheelGobo: ROT_GOBO_SODIUM,
          rotation: offDoor > 0 ? 14 : 0,
          focus: 155,
        },
        hazer: [28, 75],
        strips: (line, pixel) => {
          const { v, cx } = surface(line, pixel);
          const width = mix(0.32, 1.05, open);
          const horiz = 1 - smooth(clamp01(cx / width));
          const depth = mix(0.2, 1, v * v);
          const breath = 0.72 + 0.28 * osc(t / 32 - v * 0.25);
          const colour = blend(EMBER, SODIUM, 0.35 + 0.65 * v);
          return scale(colour, mix(0.05, 0.28, open) * horiz * depth * breath);
        },
      };
    },
  },
  {
    id: "sodium",
    name: "Sodium",
    bars: 32,
    morphBeats: 16,
    look: (t) => {
      const sway = band(t, 0, 24, 108, 124);
      // Close spot at beat 124 so Steel can index the light-blue wheel in black.
      const spotOut = 1 - ramp(t, 114, 124);
      // A figure eight over the floor, from under the rig to the middle of the room.
      const point = [
        0.4 + 1.5 * sway * Math.sin((TAU * t) / 32),
        0,
        mix(-1.5, -0.7 + 2.1 * Math.sin((TAU * t) / 64), sway),
      ];
      return {
        ...DARK,
        hero: {
          ...DARK.hero,
          ...aim(point),
          spot: Math.round(mix(120, 160, ramp(t, 0, 24)) * spotOut * changeInBlack(t, 64)),
          wheel: WHEEL_ORANGE,
          wheelGobo: t < 64 ? ROT_GOBO_SODIUM : ROT_GOBO_SHARDS,
          rotation: 18,
          focus: 150,
          wash: Math.round(mix(18, 48, ramp(t, 96, 124))),
          rgbw: [190, 74, 4, 0],
        },
        hazer: [32, 80],
        strips: (line, pixel) => {
          const { u, v } = surface(line, pixel);
          const tide = osc(t / 32 - v * 0.85 - u * 0.25);
          return scale(blend(EMBER, SODIUM, tide), mix(0.14, 0.38, tide));
        },
      };
    },
  },
  {
    id: "steel",
    name: "Steel",
    bars: 48,
    morphBeats: 32,
    look: (t) => {
      // Hold spot at 0 for beats 0..6 for dark wheel settle, then dim before Undertow.
      const spotEnv = band(t, 6, 28, 172, 188);
      const sway = band(t, 16, 40, 160, 184);
      const coolIn = ramp(t, 0, 48);
      const dive = ramp(t, 136, 192);
      const washFade = ramp(t, 144, 192);
      // Side to side past both walls, so the gobo climbs the molton, then back over the floor.
      const point = [
        0.2 + 3.4 * sway * Math.sin((TAU * t) / 32),
        0,
        -0.5 + 2.0 * sway * Math.sin((TAU * t) / 96),
      ];
      return {
        ...DARK,
        hero: {
          ...DARK.hero,
          ...aim(point),
          spot: Math.round(175 * spotEnv * changeInBlack(t, 96)),
          wheel: WHEEL_LIGHT_BLUE,
          wheelGobo: t < 96 ? ROT_GOBO_STEEL : ROT_GOBO_BREAKUP,
          rotation: 32,
          focus: Math.round(mix(145, 125, ramp(t, 128, 188))),
          wash: Math.round(mix(48, 32, washFade)),
          rgbw: blend([20, 82, 195, 65], [0, 18, 160, 10], washFade),
        },
        hazer: [38, 85],
        strips: (line, pixel) => {
          const { u, v } = surface(line, pixel);
          const sheet = osc(t / 32 + u * 1.05 - v * 0.72);
          const steelTone = blend(STEEL, ICE, 0.45 * sheet * sheet);
          const warmEdge = blend(SODIUM, steelTone, clamp01(coolIn + v * 0.7));
          const colour = blend(warmEdge, DEEP, dive * (0.45 + 0.55 * v));
          return scale(colour, mix(0.16, 0.46, sheet) * mix(1, 0.55, dive));
        },
      };
    },
  },
  {
    id: "undertow",
    name: "Undertow",
    bars: 32,
    morphBeats: 16,
    look: (t) => {
      const sparkEnv = band(t, 8, 24, 108, 128);
      return {
        ...DARK,
        hero: {
          ...DARK.hero,
          // The wash leans on the garage door in cobalt.
          ...aim([0.25 * Math.sin((TAU * t) / 64), 1.1, DOOR]),
          spot: 0,
          wheel: WHEEL_LIGHT_BLUE,
          wheelGobo: ROT_GOBO_BREAKUP,
          rotation: 0,
          focus: 115,
          wash: Math.round(70 * (0.7 + 0.3 * osc(t / 32))),
          rgbw: [0, 16, 155, 0],
        },
        hazer: [52, 70],
        uv: Math.round(mix(75, 100, osc(t / 32)) * ramp(t, 0, 16)),
        ball: {
          pan: 0.5 + 0.42 * Math.sin((TAU * t) / 64),
          tilt: 0.42 + 0.18 * Math.sin((TAU * t) / 24),
          master: Math.round(85 * ramp(t, 8, 32)),
          leds: (led) => {
            const pulse = 0.65 + 0.35 * osc(t / 32 + led / 10);
            const tone = led % 2 ? [0, 36, 185, 22] : [0, 14, 165, 0];
            return scale(tone, pulse);
          },
        },
        strips: (line, pixel) => {
          const { v } = surface(line, pixel);
          const base = scale(DEEP, mix(0.06, 0.15, osc(t / 64 + v * 0.6)));
          const sp = sparkle(line, pixel, t) * sparkEnv;
          return add(base, scale(ICE, 0.4 * sp));
        },
      };
    },
  },
  {
    id: "rise",
    name: "Rise",
    bars: 32,
    morphBeats: 8,
    look: (t) => {
      const lift = smooth(clamp01(t / 120));
      const breath = t >= 124 ? 0 : 1;
      // Pre-mark white wheel, prism, and tilt during beats 126..128 while spot is blacked out.
      const mark = t >= 126;
      const tailOut = 1 - ramp(t, 0, 48);
      const cycles = chirpCycles(t, 120, 1 / 48, 1 / 16);
      // The spot walks from under the rig toward the audience, one step each two bars.
      const step = Math.min(15, Math.floor(t / 8) + smooth(clamp01((t % 8) / 4)));
      const walk = [0.3 + 1.4 * lift * Math.sin((TAU * t) / 16), 0, -2.8 + (4.3 * step) / 15];
      return {
        ...DARK,
        hero: mark
          ? {
              ...DARK.hero,
              ...aim(peakPoint(0, 0.75)),
              spot: 0,
              wheel: WHEEL_WHITE,
              wheelGobo: ROT_GOBO_BREAKUP,
              rotation: 48,
              focus: 150,
              prism: 60,
              wash: 0,
              rgbw: [210, 82, 0, 0],
            }
          : {
              ...DARK.hero,
              ...aim(walk),
              spot: Math.round(mix(30, 215, lift) * ramp(t, 0, 12) * breath),
              wheel: WHEEL_LIGHT_BLUE,
              wheelGobo: ROT_GOBO_BREAKUP,
              rotation: Math.round(mix(16, 82, lift)),
              focus: Math.round(mix(115, 155, lift)),
              wash: Math.round(30 * tailOut),
              rgbw: [0, 16, 155, 0],
            },
        hazer: [Math.round(mix(64, 42, lift)), 95],
        uv: Math.round(88 * tailOut),
        ball: {
          pan: 0.5,
          tilt: 0.42,
          master: Math.round(85 * tailOut),
          leds: (led) => (led % 2 ? [0, 36, 185, 22] : [0, 14, 165, 0]),
        },
        strips: (line, pixel) => {
          if (!breath) return [0, 0, 0, 0];
          const { v, cx } = surface(line, pixel);
          const ripple = osc(cycles - v * 0.8);
          const corridor = mix(1, 1 - 0.65 * smooth(cx), lift);
          const spineTease = ramp(t, 88, 120) * (1 - smooth(clamp01(cx / 0.35)));
          const cold = blend(DEEP, blend(STEEL, ICE, 0.55 * lift), 0.35 + 0.65 * lift);
          const colour = blend(cold, SODIUM, 0.55 * spineTease);
          return scale(colour, mix(0.14, 0.58, lift) * corridor * (0.55 + 0.45 * ripple));
        },
      };
    },
  },
  {
    id: "peak",
    name: "Peak",
    bars: 64,
    morphBeats: 0,
    look: (t) => {
      const hit = blinderEnvelope(
        t,
        [
          [0, 1],
          [64, 0.78],
          [128, 0.74],
          [192, 0.55],
        ],
        8,
      );
      const act2 = band(t, 64, 80, 200, 224);
      const release = ramp(t, 192, 248);
      // Close spot at beat 250 so Afterglow can pull the prism and index amber in black.
      const spotOut = 1 - ramp(t, 236, 250);
      const ballT = Math.max(0, t - 64);
      return {
        ...DARK,
        hero: {
          ...DARK.hero,
          // The prism fans circle the whole floor, widest in the second act.
          ...aim(peakPoint(t, mix(0.75, 1, act2) * mix(1, 0.6, release))),
          spot: Math.round(mix(235, 185, release) * spotOut),
          wheel: WHEEL_WHITE,
          wheelGobo: ROT_GOBO_BREAKUP,
          rotation: Math.round(mix(48, 28, release)),
          focus: 150,
          prism: t < 64 ? 60 : 146,
          wash: 55,
          rgbw: [210, 82, 0, 0],
        },
        hazer: [Math.round(mix(36, 18, release)), 85],
        ball: {
          pan: 0.5 + 0.44 * Math.sin((TAU * ballT) / 48),
          tilt: 0.42 + 0.2 * Math.sin((TAU * ballT) / 20),
          master: Math.round(110 * act2),
          leds: (led) => (led % 2 ? [255, 118, 12, 18] : [210, 82, 4, 0]),
        },
        frost: [45 * hit, 14 * hit, 0, 215 * hit, 0, 0, hit > 0 ? 165 : 0],
        strips: (line, pixel) => {
          const { v, cx } = surface(line, pixel);
          const surge = osc(t / 16 - cx * 0.75 - act2 * v * 0.35);
          const coolAmount = smooth(v) * (1 - 0.35 * release);
          const colour = blend(blend(SODIUM, STEEL, coolAmount), ICE, 0.35 * hit);
          const level = mix(0.18, mix(0.62, 0.34, release), surge) + 0.16 * hit;
          return scale(colour, level);
        },
      };
    },
  },
  {
    id: "afterglow",
    name: "Afterglow",
    bars: 48,
    morphBeats: 32,
    look: (t) => {
      // Hold spot at 0 for beats 0..6 while prism exits and orange wheel settles.
      const spotIn = ramp(t, 6, 32);
      const calm = ramp(t, 96, 192);
      const iceFade = 1 - ramp(t, 48, 144);
      return {
        ...DARK,
        hero: {
          ...DARK.hero,
          // Dots drift along the left wall, then settle on the garage door.
          ...aim(
            along(
              [-3.2, 0.3, -0.8 + 1.6 * Math.sin((TAU * t) / 64)],
              [-1.5 + 0.2 * Math.sin((TAU * t) / 64), 1.2, DOOR],
              calm,
            ),
          ),
          spot: Math.round(mix(140, 110, calm) * spotIn),
          wheel: WHEEL_ORANGE,
          gobo: STATIC_GOBO_DOTS,
          focus: 155,
          wash: Math.round(mix(40, 12, calm)),
          rgbw: [170, 64, 2, 0],
        },
        hazer: [16, 65],
        strips: (line, pixel) => {
          const { u, v } = surface(line, pixel);
          const breath = osc(t / 64 - u * 0.5 + v * 0.3);
          const warm = scale(
            blend(EMBER, SODIUM, 0.4 + 0.6 * v),
            mix(0.12, 0.32, breath) * mix(0.55, 1, v),
          );
          const cool = scale(ICE, 0.14 * iceFade * (1 - v) * (1 - v));
          return add(warm, cool);
        },
      };
    },
  },
  {
    id: "last-light",
    name: "Last Light",
    bars: 28,
    morphBeats: 16,
    look: (t) => {
      const stripFade = 1 - ramp(t, 0, 64);
      const spotOut = 1 - ramp(t, 56, 96);
      return {
        ...DARK,
        hero: {
          ...DARK.hero,
          ...aim([-1.5, mix(1.2, 1.5, ramp(t, 0, 96)), DOOR]),
          spot: Math.round(110 * spotOut),
          wheel: WHEEL_ORANGE,
          gobo: STATIC_GOBO_DOTS,
          focus: 155,
          wash: Math.round(12 * (1 - ramp(t, 0, 32))),
          rgbw: [165, 62, 0, 0],
        },
        hazer: [Math.round(14 * (1 - ramp(t, 0, 32))), Math.round(55 * (1 - ramp(t, 0, 64)))],
        strips: (line, pixel) => {
          if (stripFade <= 0) return [0, 0, 0, 0];
          const { v, cx } = surface(line, pixel);
          const span = mix(0.16, 1, stripFade);
          const filament = 1 - smooth(clamp01(cx / span));
          const rear = mix(0.15 * stripFade, 1, v * v);
          return scale(blend(EMBER, SODIUM, stripFade), 0.26 * stripFade * filament * rear);
        },
      };
    },
  },
];

// The bytes of one look, by fixture and offset, and the 16-bit axes as words.
export function lookBytes(look) {
  const bytes = [];
  const words = [];
  const h = look.hero;
  words.push(["hero", 0, word(h.pan)], ["hero", 2, word(h.tilt)]);
  bytes.push(
    ["hero", 5, byte(h.spot)],
    ["hero", 6, 0],
    ["hero", 7, byte(h.wheel)],
    ["hero", 8, byte(h.gobo)],
    ["hero", 9, byte(h.wheelGobo)],
    ["hero", 10, byte(h.rotation)],
    ["hero", 11, byte(h.focus)],
    ["hero", 12, byte(h.prism)],
    ["hero", 13, byte(h.wash)],
    ["hero", 14, 0],
    ...h.rgbw.map((v, i) => ["hero", 15 + i, byte(v)]),
    ["hazer", 0, byte(look.hazer[0])],
    ["hazer", 1, byte(look.hazer[1])],
    ["thunder", 0, byte(look.uv)],
    ["thunder", 1, 0],
    ["ball", 5, byte(look.ball.master)],
    ["ball", 6, 0],
  );
  words.push(
    ["ball", 0, word(look.ball.pan)],
    ["ball", 2, word(look.ball.tilt * (191 / 255))],
  );
  for (let led = 0; led < 10; led += 1) {
    look.ball.leds(led).forEach((v, i) => bytes.push(["ball", 7 + led * 4 + i, byte(v)]));
  }
  look.frost.forEach((v, i) => bytes.push(["frost", i, byte(v)]));
  for (let line = 0; line < LINES; line += 1) {
    for (let pixel = 0; pixel < PIXELS; pixel += 1) {
      look.strips(line, pixel).forEach((v, i) =>
        bytes.push([`strip${line + 1}`, pixel * 4 + i, byte(v)]),
      );
    }
  }
  return { bytes, words };
}

// Sample a phrase every `step` beats. Discrete channels snap cleanly while continuous channels morph.
export function phraseSamples(phrase, previousEnd, step) {
  const length = phrase.bars * 4;
  const samples = [];
  for (let t = 0; t <= length; t += step) {
    const own = lookBytes(phrase.look(t, length));
    const f = phrase.morphBeats <= 0 ? 1 : smooth(clamp01(t / phrase.morphBeats));
    samples.push({
      atBeat: t,
      bytes: own.bytes.map(([id, offset, v], i) => {
        const prev = previousEnd.bytes[i][2];
        const next = DISCRETE.has(`${id}:${offset}`) ? (f > 0 ? v : prev) : byte(mix(prev, v, f));
        return [id, offset, next];
      }),
      words: own.words.map(([id, offset, v], i) => [
        id,
        offset,
        Math.max(0, Math.min(65_535, Math.round(mix(previousEnd.words[i][2], v, f)))),
      ]),
    });
  }
  return samples;
}

export const DARK_BYTES = lookBytes(DARK);
