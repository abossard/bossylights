const Q32 = 1n << 32n;
const Q64_MASK = (1n << 64n) - 1n;
const U32_MASK = Q32 - 1n;
const HALF_Q32 = 1n << 31n;
const QUARTER_TURN = 1n << 30n;
const TABLE_STEP = 1n << 22n;
const SPARKLE_CELL = 0x9e37_79b1n;
const SPARKLE_SLOT = 0x85eb_ca6bn;
const MAX_CELLS = 10_922;

export const Q32_ONE = Q32;

export const EFFECT_SETTINGS = Object.freeze({
  measure: Object.freeze({ min: 1, max: 32, default: 4 }),
  wave: Object.freeze({
    spread: Object.freeze({ min: 0, max: 100, default: 100 }),
    direction: Object.freeze({ choices: ["Right", "Left", "Down", "Up"], default: "Right" }),
  }),
  stripes: Object.freeze({
    size: Object.freeze({ min: 1, max: 64, default: 4 }),
    direction: Object.freeze({ choices: ["Right", "Left", "Down", "Up"], default: "Right" }),
  }),
  plasma: Object.freeze({
    scale: Object.freeze({ min: 1, max: 8, default: 1 }),
  }),
  sparkle: Object.freeze({
    density: Object.freeze({ min: 1, max: 100, default: 10 }),
    rate: Object.freeze({ min: 1, max: 8, default: 4 }),
    fade: Object.freeze({ choices: ["Off", "On"], default: "On" }),
    seed: Object.freeze({ min: 0, max: 65_535, default: 1 }),
    background: Object.freeze({ choices: ["Black", "Through"], default: "Black" }),
  }),
});

export function q32Beats(beat, speed = 1) {
  const [beatNumerator, beatDivisor] = decimalRatio(beat);
  const [speedNumerator, speedDivisor] = decimalRatio(speed);
  return BigInt.asUintN(
    64,
    floorDiv(
      beatNumerator * speedNumerator * Q32,
      beatDivisor * speedDivisor,
    ),
  );
}

export function lowerColour(value, kind = "Rgb") {
  const colour = normalizeColour(value);
  switch (normalizeCellKind(kind)) {
    case "Rgb":
      return [colour.red, colour.green, colour.blue];
    case "Rgbw": {
      const white = Math.min(colour.red, colour.green, colour.blue);
      return [colour.red - white, colour.green - white, colour.blue - white, white];
    }
    case "Cmy":
      return [
        65_535 - colour.red,
        65_535 - colour.green,
        65_535 - colour.blue,
      ];
    case "Level":
      return [Math.max(colour.red, colour.green, colour.blue)];
    default:
      throw new RangeError(`Unknown effect cell kind: ${kind}`);
  }
}

export const lowerColor = lowerColour;

export function lowerColourBytes(value, kind = "Rgb") {
  return lowerColour(value, kind).map((word) => word >> 8);
}

export const lowerColorBytes = lowerColourBytes;

export function evaluateMatrixEffect(plan, context = {}) {
  const cells = evaluateEffectCells(plan, context);
  const offers = cells.flatMap((cell) => cell.offers);
  const fixedOffers = fixedOffersOf(plan.fixed);
  const fixedByChannel = new Map();

  for (const offer of fixedOffers) {
    const previous = fixedByChannel.get(offer.channel);
    if (previous === undefined) {
      fixedByChannel.set(offer.channel, offer.value);
    } else if (previous !== offer.value) {
      throw new RangeError(
        `Conflicting fixed offers for channel ${offer.channel}.`,
      );
    }
  }

  const cellChannels = new Set(
    cells.flatMap((cell) => cell.channels),
  );
  for (const channel of fixedByChannel.keys()) {
    if (cellChannels.has(channel)) {
      throw new RangeError(`Fixed lane duplicates matrix channel ${channel}.`);
    }
  }
  return [
    ...offers,
    ...Array.from(fixedByChannel, ([channel, value]) => ({ channel, value })),
  ];
}

export const evaluateEffect = evaluateMatrixEffect;

export function evaluateEffectCells(plan, context = {}) {
  const normalized = normalizeEffect(plan);
  const beats = beatsOf(plan, context);
  const cells = matrixCells(plan);
  const lanes = new Set();

  for (const cell of cells) {
    for (const lane of cell.lanes) {
      for (const channel of lane.channels) {
        if (lanes.has(channel)) {
          throw new RangeError(`Duplicate matrix cell channel ${channel}.`);
        }
        lanes.add(channel);
      }
    }
  }

  return cells.map((cell) => {
    const colour = paint(normalized, beats, cell);
    const words =
      colour === null ? null : orderedWords(colour, cell.kind, cell.order);
    const offers = words === null
      ? []
      : offersForLanes(cell.lanes, words);
    return {
      x: cell.x,
      y: cell.y,
      index: cell.index,
      kind: cell.kind,
      colour,
      rgb: colour === null
        ? null
        : [colour.red, colour.green, colour.blue],
      words,
      bytes: words === null ? null : words.map((word) => word >> 8),
      offers,
      channels: cell.lanes.flatMap((lane) => lane.channels),
    };
  });
}

export const paintEffect = evaluateEffectCells;

export function sparkleHash(seed, cell, slot) {
  const key =
    u32(seed) ^
    u32(BigInt(cell) * SPARKLE_CELL) ^
    u32(BigInt(slot) * SPARKLE_SLOT);
  return fmix32(key);
}

export function fmix32(value) {
  let hash = u32(value);
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85eb_ca6b) >>> 0;
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2_ae35) >>> 0;
  return (hash ^ (hash >>> 16)) >>> 0;
}

function normalizeEffect(plan) {
  const kind = normalizeEffectKind(
    plan.effectKind ?? plan.pattern ?? plan.effect?.kind ?? plan.effect,
  );
  let paletteSource =
    plan.colours ??
    plan.colors ??
    plan.palette ??
    (plan.color !== undefined ? [plan.color] : undefined) ??
    [WHITE_WORDS];
  if (
    Array.isArray(paletteSource) &&
    paletteSource.length >= 3 &&
    paletteSource.every((component) => typeof component === "number")
  ) {
    paletteSource = [paletteSource];
  }
  const palette = Array.isArray(paletteSource) ? paletteSource : [paletteSource];
  if (palette.length < 1 || palette.length > 4) {
    throw new RangeError("An effect needs from one to four colours.");
  }
  const colours = palette.map(normalizeColour);
  const settings = settingsOf(plan, kind);
  const measure = integerSetting(
    plan.measure ?? plan.effect?.measure,
    1,
    32,
    4,
    "measure",
  );
  return {
    kind,
    colours,
    measure,
    ...settings,
  };
}

function settingsOf(plan, kind) {
  const source = plan.settings ?? plan.effect?.settings ?? {};
  if (Array.isArray(source)) {
    const wanted = kind === "wave" || kind === "stripes" ? 2 : kind === "sparkle" ? 5 : 1;
    if (source.length > wanted) {
      throw new RangeError(`Too many ${kind} settings.`);
    }
    if (kind === "wave") {
      return {
        spread: setting(plan, source, "spread", 0, 100, 100, 0),
        direction: directionSetting(plan, source, 0),
      };
    }
    if (kind === "stripes") {
      return {
        size: setting(plan, source, "size", 1, 64, 4, 0),
        direction: directionSetting(plan, source, 1),
      };
    }
    if (kind === "plasma") {
      return { scale: setting(plan, source, "scale", 1, 8, 1, 0) };
    }
    return {
      density: setting(plan, source, "density", 1, 100, 10, 0),
      rate: setting(plan, source, "rate", 1, 8, 4, 1),
      fade: choiceSetting(plan, source, "fade", ["Off", "On"], "On", 2),
      seed: setting(plan, source, "seed", 0, 65_535, 1, 3),
      background: choiceSetting(
        plan,
        source,
        "background",
        ["Black", "Through"],
        "Black",
        4,
      ),
    };
  }

  switch (kind) {
    case "wave":
      return {
        spread: setting(plan, source, "spread", 0, 100, 100),
        direction: directionSetting(plan, source),
      };
    case "stripes":
      return {
        size: setting(plan, source, "size", 1, 64, 4),
        direction: directionSetting(plan, source),
      };
    case "plasma":
      return { scale: setting(plan, source, "scale", 1, 8, 1) };
    case "sparkle":
      return {
        density: setting(plan, source, "density", 1, 100, 10),
        rate: setting(plan, source, "rate", 1, 8, 4),
        fade: choiceSetting(plan, source, "fade", ["Off", "On"], "On"),
        seed: setting(plan, source, "seed", 0, 65_535, 1),
        background: choiceSetting(
          plan,
          source,
          "background",
          ["Black", "Through"],
          "Black",
        ),
      };
    default:
      throw new RangeError(`Unknown effect kind: ${kind}`);
  }
}

function paint(effect, beats, cell) {
  const phase = (beats / BigInt(effect.measure)) & U32_MASK;
  switch (effect.kind) {
    case "wave": {
      const along = wayAlong(effect.direction, cell);
      const extent = wayExtent(effect.direction, cell.matrix);
      const shift =
        (BigInt(effect.spread) * BigInt(along) * Q32) /
        (100n * BigInt(extent));
      const turn = forward(effect.direction)
        ? u32(phase - shift)
        : u32(phase + shift);
      return ramp(effect.colours, turn);
    }
    case "stripes": {
      const stripe = BigInt(effect.size);
      const repeat = stripe * BigInt(effect.colours.length);
      const whole = repeat * Q32;
      const moved = BigInt(Number(phase)) * repeat;
      const along =
        BigInt(wayAlong(effect.direction, cell)) % repeat;
      const position = forward(effect.direction) ? along : repeat - along;
      const at =
        ((position * Q32 + whole - moved) % whole) / Q32 / stripe;
      return { ...effect.colours[Number(at)] };
    }
    case "plasma": {
      const width = BigInt(cell.matrix.width);
      const height = BigInt(cell.matrix.height);
      const x = BigInt(effect.scale * cell.x) * Q32 / width;
      const y = BigInt(effect.scale * cell.y) * Q32 / height;
      const sum =
        onePlusSine(u32(x + phase)) +
        onePlusSine(u32(y - phase)) +
        onePlusSine(u32(x + y + phase)) +
        onePlusSine(u32(x - y - phase));
      return ramp(effect.colours, u32(BigInt(sum) * 8_192n));
    }
    case "sparkle": {
      const slots =
        (beats * BigInt(effect.rate)) & Q64_MASK;
      const slot = slots >> 32n;
      const fraction = slots & U32_MASK;
      const hash = sparkleHash(effect.seed, cell.index, slot);
      if (100 * (hash & 0xffff) >= effect.density * 65_536) {
        return effect.background === 1 ? null : { red: 0, green: 0, blue: 0 };
      }
      const colour =
        effect.colours[(hash >>> 16) % effect.colours.length];
      const brightness =
        effect.fade === 0 ? Q32 : Q32 - fraction;
      return scaleColour(colour, brightness);
    }
    default:
      throw new RangeError(`Unknown effect kind: ${effect.kind}`);
  }
}

function ramp(colours, turn) {
  const position = BigInt(turn) * BigInt(colours.length);
  const index = Number(position >> 32n) % colours.length;
  const weight = position & U32_MASK;
  const from = colours[index];
  const to = colours[(index + 1) % colours.length];
  const mix = (left, right) =>
    Number(
      (
        BigInt(left) * (Q32 - weight) +
        BigInt(right) * weight +
        HALF_Q32
      ) >>
        32n,
    );
  return {
    red: mix(from.red, to.red),
    green: mix(from.green, to.green),
    blue: mix(from.blue, to.blue),
  };
}

function scaleColour(colour, brightness) {
  const scale = (word) =>
    Number((BigInt(word) * brightness + HALF_Q32) >> 32n);
  return {
    red: scale(colour.red),
    green: scale(colour.green),
    blue: scale(colour.blue),
  };
}

function matrixCells(plan) {
  const width = integerSetting(plan.width, 1, 1_024, 1, "matrix width");
  const height = integerSetting(plan.height, 1, 1_024, 1, "matrix height");
  const wiringSource =
    typeof plan.wiring === "object" && plan.wiring !== null
      ? plan.wiring
      : {};
  const wiring = String(
    wiringSource.pattern ?? wiringSource.wiring ?? plan.wiring ?? "rows",
  ).toLowerCase();
  const cellInput = plan.cells;
  const matrix = { width, height, wiring };
  let cells;

  if (Array.isArray(cellInput)) {
    if (cellInput.length < 1 || cellInput.length > MAX_CELLS) {
      throw new RangeError("A matrix has from 1 to 10,922 cells.");
    }
    cells = cellInput.map((cell, position) => {
      const x = integerSetting(
        cell.x,
        0,
        width - 1,
        position % width,
        "cell x",
      );
      const y = integerSetting(
        cell.y,
        0,
        height - 1,
        Math.floor(position / width),
        "cell y",
      );
      const index = integerSetting(
        cell.index,
        0,
        0xffff_ffff,
        position,
        "cell index",
      );
      const kind = normalizeCellKind(
        cell.kind ?? cell.pixelType ?? plan.cellKind ?? plan.pixelType ?? "Rgb",
      );
      return {
        x,
        y,
        index,
        kind,
        order: colourOrder(
          cell.colourOrder ?? cell.colorOrder ?? plan.colourOrder ??
          plan.colorOrder ?? plan.pixelOrder ?? wiringSource.colourOrder ??
            wiringSource.colorOrder,
          kind,
        ),
        lanes: normalizeLanes(
          cell.lanes ?? cell.channels ?? cell.channel,
          kind,
          derivedBase(plan, x, y, kind, wiring, matrix),
        ),
        matrix,
      };
    });
  } else {
    if (width * height > MAX_CELLS) {
      throw new RangeError("A matrix has at most 10,922 cells.");
    }
    cells = [];
    const channelPlan = Array.isArray(plan.channels) ? plan.channels : null;
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const index = y * width + x;
        const kind = normalizeCellKind(
          plan.cellKinds?.[index] ?? plan.cellKind ?? plan.pixelType ?? "Rgb",
        );
        cells.push({
          x,
          y,
          index,
          kind,
          order: colourOrder(
            plan.colourOrder ?? plan.colorOrder ??
              plan.pixelOrder ?? wiringSource.colourOrder ??
              wiringSource.colorOrder,
            kind,
          ),
          lanes: normalizeLanes(
            channelPlan?.[index],
            kind,
            derivedBase(plan, x, y, kind, wiring, matrix),
          ),
          matrix,
        });
      }
    }
  }
  return cells;
}

function derivedBase(plan, x, y, kind, wiring, matrix) {
  const start = integerSetting(
    plan.startChannel ?? plan.start,
    0,
    524_287,
    0,
    "matrix start channel",
  );
  const laneCount = lowerColour(WHITE_WORDS, kind).length;
  const reverse =
    ["snake", "zigzag", "serpentine"].includes(wiring) && y % 2 === 1;
  const physicalX = reverse ? matrix.width - 1 - x : x;
  const physicalIndex = y * matrix.width + physicalX;
  return start + physicalIndex * laneCount;
}

function normalizeLanes(raw, kind, base) {
  const count = lowerColour(WHITE_WORDS, kind).length;
  const input =
    raw === undefined
      ? Array.from({ length: count }, (_, index) => base + index)
      : Array.isArray(raw)
        ? raw
        : [raw];
  if (input.length !== count) {
    throw new RangeError(`${kind} cells need ${count} channel lanes.`);
  }
  return input.map((lane) => normalizeLane(lane));
}

function normalizeLane(lane) {
  if (typeof lane === "number") {
    const channel = integerSetting(lane, 0, 524_287, 0, "cell channel");
    return { channel, channels: [channel], fine: null };
  }
  if (lane == null || typeof lane !== "object") {
    throw new TypeError("A cell lane must be a channel or lane object.");
  }
  const coarse = lane.channel ?? lane.coarse ?? lane.channels?.[0];
  const fine = lane.fineChannel ?? lane.fine ?? lane.channels?.[1] ?? null;
  const channel = integerSetting(coarse, 0, 524_287, 0, "cell channel");
  const fineChannel =
    fine === null || fine === undefined
      ? null
      : integerSetting(fine, 0, 524_287, 0, "fine channel");
  return {
    channel,
    channels:
      fineChannel === null ? [channel] : [channel, fineChannel],
    fine: fineChannel,
  };
}

function orderedWords(colour, kind, order) {
  const native = lowerColour(colour, kind);
  if (kind === "Cmy" || kind === "Level" || order.length === 0) {
    return native;
  }
  const byComponent = kind === "Rgbw"
    ? { R: native[0], G: native[1], B: native[2], W: native[3] }
    : { R: native[0], G: native[1], B: native[2] };
  return order.map((component) => byComponent[component]);
}

function offersForLanes(lanes, words) {
  const offers = [];
  lanes.forEach((lane, index) => {
    const word = words[index];
    if (lane.fine === null) {
      offers.push({ channel: lane.channel, value: word >> 8 });
    } else {
      offers.push(
        { channel: lane.channel, value: word >> 8 },
        { channel: lane.fine, value: word & 0xff },
      );
    }
  });
  return offers;
}

function fixedOffersOf(fixed) {
  if (fixed == null) return [];
  const entries = Array.isArray(fixed) ? fixed : Object.entries(fixed).map(
    ([channel, value]) => ({ channel: Number(channel), value }),
  );
  return entries.flatMap((entry) => {
    if (entry == null || typeof entry !== "object") {
      throw new TypeError("A fixed lane must be an object.");
    }
    const coarse = entry.channel ?? entry.coarse ?? entry.lane;
    const fine = entry.fineChannel ?? entry.fine ?? null;
    const channel = integerSetting(coarse, 0, 524_287, 0, "fixed channel");
    const isWord = entry.word !== undefined;
    const raw = entry.word ?? entry.value ?? 65_535;
    const word = integerSetting(raw, 0, 65_535, 0, "fixed value");
    if (fine === null) {
      return [{
        channel,
        value: isWord || word > 255 ? word >> 8 : word,
      }];
    }
    const fineChannel = integerSetting(
      fine,
      0,
      524_287,
      0,
      "fixed fine channel",
    );
    return [
      { channel, value: word >> 8 },
      { channel: fineChannel, value: word & 0xff },
    ];
  });
}

function beatsOf(plan, context) {
  if (context.beatsQ32 !== undefined) {
    return BigInt.asUintN(64, BigInt(context.beatsQ32));
  }
  if (context.beats !== undefined) {
    return BigInt.asUintN(64, BigInt(context.beats));
  }
  const beat = subtractDecimal(context.beat ?? plan.beat ?? 0, context.startedBeat ?? 0);
  return q32Beats(beat, context.speed ?? plan.speed ?? 1);
}

function subtractDecimal(value, start) {
  const [left, leftDivisor] = decimalRatio(value);
  const [right, rightDivisor] = decimalRatio(start);
  const numerator = left * rightDivisor - right * leftDivisor;
  const divisor = leftDivisor * rightDivisor;
  return decimalString(numerator, divisor);
}

function decimalString(numerator, divisor) {
  if (divisor === 1n) return numerator.toString();
  const sign = numerator < 0n ? "-" : "";
  const absolute = numerator < 0n ? -numerator : numerator;
  const whole = absolute / divisor;
  let remainder = absolute % divisor;
  let digits = "";
  let places = 0;
  while (remainder !== 0n && places < 18) {
    remainder *= 10n;
    digits += String(remainder / divisor);
    remainder %= divisor;
    places += 1;
  }
  return `${sign}${whole}${digits ? `.${digits}` : ""}`;
}

function decimalRatio(value) {
  if (typeof value === "bigint") return [value, 1n];
  const text = String(value).trim().toLowerCase();
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/.test(text)) {
    throw new TypeError(`Expected an exact numeric value, got ${value}.`);
  }
  const match = text.match(
    /^([+-]?)(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/,
  );
  const sign = match[1] === "-" ? -1n : 1n;
  const integer = match[2] || "0";
  const fraction = match[3] ?? "";
  const exponent = Number.parseInt(match[4] ?? "0", 10);
  let numerator = sign * BigInt(`${integer}${fraction}`);
  let divisor = 10n ** BigInt(fraction.length);
  if (exponent >= 0) numerator *= 10n ** BigInt(exponent);
  else divisor *= 10n ** BigInt(-exponent);
  return reduceRatio(numerator, divisor);
}

function reduceRatio(numerator, divisor) {
  if (numerator === 0n) return [0n, 1n];
  const factor = gcd(numerator < 0n ? -numerator : numerator, divisor);
  return [numerator / factor, divisor / factor];
}

function gcd(left, right) {
  let a = left;
  let b = right;
  while (b !== 0n) [a, b] = [b, a % b];
  return a;
}

function normalizeColour(value) {
  if (value == null) throw new TypeError("An effect colour is required.");
  if (typeof value === "string") {
    const match = value.match(/^#([0-9a-f]{6}|[0-9a-f]{3})$/i);
    if (!match) throw new TypeError(`Invalid effect colour: ${value}.`);
    const digits = match[1].length === 3
      ? [...match[1]].map((part) => part + part).join("")
      : match[1];
    return {
      red: Number.parseInt(digits.slice(0, 2), 16) * 257,
      green: Number.parseInt(digits.slice(2, 4), 16) * 257,
      blue: Number.parseInt(digits.slice(4, 6), 16) * 257,
    };
  }
  if (!Array.isArray(value) && typeof value === "object") {
    return {
      red: integerSetting(value.red ?? value.r, 0, 65_535, 0, "red"),
      green: integerSetting(value.green ?? value.g, 0, 65_535, 0, "green"),
      blue: integerSetting(value.blue ?? value.b, 0, 65_535, 0, "blue"),
    };
  }
  if (!Array.isArray(value) || value.length < 3) {
    throw new TypeError("An effect colour needs red, green and blue.");
  }
  const words =
    value.words === true || value.some((component) => component > 255);
  return {
    red: colourComponent(value[0], words),
    green: colourComponent(value[1], words),
    blue: colourComponent(value[2], words),
  };
}

function colourComponent(value, words) {
  const component = integerSetting(
    value,
    0,
    words ? 65_535 : 255,
    0,
    "colour component",
  );
  return words ? component : component * 257;
}

function normalizeEffectKind(value) {
  const name = String(value ?? "").toLowerCase();
  const normalized =
    name === "wave"
      ? "wave"
      : name === "stripes"
        ? "stripes"
        : name === "plasma"
          ? "plasma"
          : name === "sparkle"
            ? "sparkle"
            : null;
  if (normalized === null) throw new RangeError(`Unknown effect kind: ${value}`);
  return normalized;
}

function normalizeCellKind(value) {
  const kind = String(value ?? "Rgb").replace(/[\s_-]/g, "").toLowerCase();
  if (kind === "rgb") return "Rgb";
  if (kind === "rgbw") return "Rgbw";
  if (kind === "cmy") return "Cmy";
  if (kind === "level") return "Level";
  throw new RangeError(`Unknown effect cell kind: ${value}`);
}

function colourOrder(value, kind) {
  if (kind === "Cmy" || kind === "Level") return [];
  const expected = kind === "Rgbw" ? "RGBW" : "RGB";
  let text = String(value ?? expected).toUpperCase().replace(/[\s,_-]/g, "");
  if (kind === "Rgbw" && !text.includes("W")) text += "W";
  const sorted = [...text].sort().join("");
  const wanted = [...expected].sort().join("");
  if (text.length !== expected.length || sorted !== wanted) {
    throw new RangeError(`${kind} colour order must be a permutation of ${expected}.`);
  }
  return [...text];
}

function setting(plan, source, name, minimum, maximum, fallback, position) {
  const value =
    plan[name] ??
    source?.[name] ??
    (position === undefined ? undefined : source?.[position]);
  return integerSetting(value, minimum, maximum, fallback, name);
}

function integerSetting(value, minimum, maximum, fallback, label) {
  const normalized = value === undefined || value === null ? fallback : Number(value);
  if (
    !Number.isInteger(normalized) ||
    normalized < minimum ||
    normalized > maximum
  ) {
    throw new RangeError(
      `${label} must be an integer from ${minimum} to ${maximum}.`,
    );
  }
  return normalized;
}

function directionSetting(plan, source, position) {
  return choiceSetting(
    plan,
    source,
    "direction",
    ["Right", "Left", "Down", "Up"],
    "Right",
    position,
  );
}

function choiceSetting(plan, source, name, choices, fallback, position) {
  const value =
    plan[name] ??
    source?.[name] ??
    (position === undefined ? undefined : source?.[position]) ??
    fallback;
  if (typeof value === "boolean") {
    return Number(value);
  }
  if (typeof value === "number") {
    if (!Number.isInteger(value) || value < 0 || value >= choices.length) {
      throw new RangeError(
        `${name} must be one of ${choices.join(", ")}.`,
      );
    }
    return value;
  }
  const index = choices.findIndex(
    (choice) => choice.toLowerCase() === String(value).toLowerCase(),
  );
  if (index < 0) {
    throw new RangeError(`${name} must be one of ${choices.join(", ")}.`);
  }
  return index;
}

function forward(direction) {
  return direction === 0 || direction === 2;
}

function wayAlong(direction, cell) {
  return direction === 0 || direction === 1 ? cell.x : cell.y;
}

function wayExtent(direction, matrix) {
  return direction === 0 || direction === 1 ? matrix.width : matrix.height;
}

function floorDiv(left, right) {
  let result = left / right;
  if (left < 0n && left % right !== 0n) result -= 1n;
  return result;
}

function u32(value) {
  return Number(BigInt.asUintN(32, BigInt(value)));
}

function u32Big(value) {
  return BigInt.asUintN(32, BigInt(value));
}

export function onePlusSine(turn) {
  const at = u32Big(turn);
  const quadrant = Number(at >> 30n);
  const inside = at & (QUARTER_TURN - 1n);
  const fromZero = quadrant & 1
    ? QUARTER_TURN - inside
    : inside;
  const index = Number(fromZero >> 22n);
  const weight = fromZero & (TABLE_STEP - 1n);
  const low = BigInt(SINE_QUARTER[index]);
  const high = BigInt(
    SINE_QUARTER[index + 1] ?? SINE_QUARTER[index],
  );
  const sine = Number(
    (low * (TABLE_STEP - weight) + high * weight + TABLE_STEP / 2n) /
      TABLE_STEP,
  );
  return quadrant < 2 ? 65_536 + sine : 65_536 - sine;
}

const WHITE_WORDS = [65_535, 65_535, 65_535];

const SINE_QUARTER = [
  0, 402, 804, 1206, 1608, 2010, 2412, 2814, 3216, 3617, 4019, 4420, 4821, 5222,
  5623, 6023, 6424, 6824, 7224, 7623, 8022, 8421, 8820, 9218, 9616, 10014,
  10411, 10808, 11204, 11600, 11996, 12391, 12785, 13180, 13573, 13966, 14359,
  14751, 15143, 15534, 15924, 16314, 16703, 17091, 17479, 17867, 18253, 18639,
  19024, 19409, 19792, 20175, 20557, 20939, 21320, 21699, 22078, 22457, 22834,
  23210, 23586, 23961, 24335, 24708, 25080, 25451, 25821, 26190, 26558, 26925,
  27291, 27656, 28020, 28383, 28745, 29106, 29466, 29824, 30182, 30538, 30893,
  31248, 31600, 31952, 32303, 32652, 33000, 33347, 33692, 34037, 34380, 34721,
  35062, 35401, 35738, 36075, 36410, 36744, 37076, 37407, 37736, 38064, 38391,
  38716, 39040, 39362, 39683, 40002, 40320, 40636, 40951, 41264, 41576, 41886,
  42194, 42501, 42806, 43110, 43412, 43713, 44011, 44308, 44604, 44898, 45190,
  45480, 45769, 46056, 46341, 46624, 46906, 47186, 47464, 47741, 48015, 48288,
  48559, 48828, 49095, 49361, 49624, 49886, 50146, 50404, 50660, 50914, 51166,
  51417, 51665, 51911, 52156, 52398, 52639, 52878, 53114, 53349, 53581, 53812,
  54040, 54267, 54491, 54714, 54934, 55152, 55368, 55582, 55794, 56004, 56212,
  56418, 56621, 56823, 57022, 57219, 57414, 57607, 57798, 57986, 58172, 58356,
  58538, 58718, 58896, 59071, 59244, 59415, 59583, 59750, 59914, 60075, 60235,
  60392, 60547, 60700, 60851, 60999, 61145, 61288, 61429, 61568, 61705, 61839,
  61971, 62101, 62228, 62353, 62476, 62596, 62714, 62830, 62943, 63054, 63162,
  63268, 63372, 63473, 63572, 63668, 63763, 63854, 63944, 64031, 64115, 64197,
  64277, 64354, 64429, 64501, 64571, 64639, 64704, 64766, 64827, 64884, 64940,
  64993, 65043, 65091, 65137, 65180, 65220, 65259, 65294, 65328, 65358, 65387,
  65413, 65436, 65457, 65476, 65492, 65505, 65516, 65525, 65531, 65535, 65536,
];
