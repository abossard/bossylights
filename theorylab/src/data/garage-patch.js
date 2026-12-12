import { parseQxf } from "../../../research/rig-viz/qxf.mjs";

const PIXEL_TYPES = ["red", "green", "blue", "white"];
const POSITION_CHANNELS = new Set(["pan-coarse", "pan-fine", "tilt-coarse", "tilt-fine"]);
const CONTROL_CHANNELS = new Set([
  "position-speed",
  "focus",
  "prism",
  "gobo",
  "gobo-spin",
  "colour-wheel",
  "colour-macro",
  "colour-sequence",
  "temperature",
  "duration",
  "sound",
  "show",
  "reset",
  "frost",
  "fan",
  "haze",
]);

function integer(value, name) {
  if (!Number.isInteger(value)) throw new Error(`Invalid garage ${name}: ${value}`);
  return value;
}

function poseOf(fixture) {
  if (fixture.pose) {
    return {
      ...fixture.pose,
      position: [...(fixture.pose.position ?? fixture.position ?? [0, 0, 0])],
      rotation: [...(fixture.pose.rotation ?? fixture.rotation ?? [0, 0, 0])],
      mount: fixture.pose.mount ?? fixture.mount,
    };
  }
  return {
    mount: fixture.mount,
    position: [...(fixture.position ?? [0, 0, 0])],
    rotation: [...(fixture.rotation ?? [0, 0, 0])],
  };
}

function pixelMode(fixture) {
  if (
    !Number.isInteger(fixture.pixels) ||
    fixture.pixels < 1 ||
    fixture.mode !== "RGBW"
  ) {
    throw new Error(`Invalid RGBW pixel row ${fixture.name}`);
  }
  return {
    manufacturer: "WLED",
    model: `${fixture.pixels} RGBW pixels`,
    type: "LED Bar",
    mode: fixture.mode,
    channels: Array.from({ length: fixture.pixels * 4 }, (_, offset) => {
      const color = PIXEL_TYPES[offset % 4];
      return {
        offset,
        pixel: Math.floor(offset / 4),
        name: `Pixel ${1 + Math.floor(offset / 4)} ${color}`,
        preset: `Intensity${color[0].toUpperCase()}${color.slice(1)}`,
        group: "Intensity",
        colour: color,
        byte: 0,
        defaultValue: 0,
        capabilities: [],
        head: Math.floor(offset / 4),
        actsOn: null,
        type: color,
      };
    }),
    heads: Array.from({ length: fixture.pixels }, (_, pixel) => [
      pixel * 4,
      pixel * 4 + 1,
      pixel * 4 + 2,
      pixel * 4 + 3,
    ]),
    physical: null,
  };
}

function channelType(channel) {
  if (channel.type) return channel.type;
  const name = channel.name.toLowerCase();
  const preset = channel.preset ?? "";
  if (preset === "PositionPanFine") return "pan-fine";
  if (preset === "PositionTiltFine") return "tilt-fine";
  if (preset === "PositionPan" || /^pan$/.test(name)) return "pan-coarse";
  if (preset === "PositionTilt" || /^tilt$/.test(name)) return "tilt-coarse";
  if (preset.startsWith("SpeedPanTilt")) return "position-speed";

  const intensity = /^Intensity(?:Master)?(?:Dimmer)?$/.test(preset);
  if (intensity) {
    if (name.startsWith("spot")) return "spot-dimmer";
    if (name.startsWith("wash")) return "wash-dimmer";
    return "dimmer";
  }
  const color = /^Intensity(Red|Green|Blue|White)$/.exec(preset)?.[1];
  if (color) return color.toLowerCase();
  if (/\b(red)\b/.test(name)) return "red";
  if (/\b(green)\b/.test(name)) return "green";
  if (/\b(blue)\b/.test(name)) return "blue";
  if (/\b(?:warm|cold|cool)?\s*white\b/.test(name)) return "white";
  if (/strob|shutter/.test(name) || preset.startsWith("Shutter")) return "strobe";
  if (preset.startsWith("BeamFocus") || name === "focus") return "focus";
  if (channel.group === "Prism") return "prism";
  if (channel.group === "Gobo") {
    return /rotat|index/.test(name) || channel.actsOn !== null ? "gobo-spin" : "gobo";
  }
  if (channel.group === "Colour") {
    if (/wheel/.test(name)) return "colour-wheel";
    return /sequence/.test(name) ? "colour-sequence" : "colour-macro";
  }
  if (/temperature/.test(name)) return "temperature";
  if (/\bhaze\b|\bfog\b/.test(name)) return "haze";
  if (/\bfan\b/.test(name)) return "fan";
  if (/frost/.test(name)) return "frost";
  if (/duration/.test(name)) return "duration";
  if (/microphone|^sound/.test(name)) return "sound";
  if (/show|scene|programme|program/.test(name)) return "show";
  if (/reset/.test(name)) return "reset";
  return "control";
}

function followsFor(type) {
  if (POSITION_CHANNELS.has(type) || CONTROL_CHANNELS.has(type)) return [];
  return ["master", "blackout"];
}

function isJumpType(type) {
  return [
    "strobe",
    "colour-wheel",
    "colour-macro",
    "colour-sequence",
    "gobo",
    "gobo-spin",
    "prism",
    "show",
    "reset",
  ].includes(type);
}

function canonicalChannel(source, fixture) {
  const channel = fixture.channelStart + source.offset;
  const type = channelType(source);
  const rule = {
    channel,
    offset: source.offset,
    name: source.name,
    fixture: fixture.name,
    fixtureId: fixture.id,
    type,
    universe: Math.floor(channel / 512) + 1,
    address: (channel % 512) + 1,
    rest: Number(source.defaultValue ?? 0),
    dark: 0,
    tie: "latest",
    jump: isJumpType(type),
    follows: followsFor(type),
    preset: source.preset ?? "",
    group: source.group ?? "",
    colour: source.colour ?? "",
    byte: Number(source.byte ?? 0),
    defaultValue: Number(source.defaultValue ?? 0),
    capabilities: (source.capabilities ?? []).map((capability) => ({
      ...capability,
    })),
    head: source.head ?? -1,
    actsOn: source.actsOn ?? null,
  };
  if (Number.isInteger(source.pixel)) rule.pixel = source.pixel;
  return rule;
}

function wordRule(fixture, axis, coarse, fine) {
  const id = `${fixture.id}-${axis}`;
  const coarseChannel = fixture.channels.find(
    (channel) => channel.offset === coarse.offset,
  );
  const fineChannel = fixture.channels.find(
    (channel) => channel.offset === fine.offset,
  );
  coarseChannel.pair = id;
  fineChannel.pair = id;
  return {
    id,
    name: `${fixture.name} ${axis}`,
    fixture: fixture.name,
    fixtureId: fixture.id,
    channels: [coarseChannel.channel, fineChannel.channel],
    rest: (coarse.rest << 8) | fine.rest,
    dark: (coarseChannel.dark << 8) | fineChannel.dark,
    tie: "latest",
    jump: false,
    follows: [],
  };
}

function pairsFor(fixture) {
  const pairs = [];
  for (const axis of ["pan", "tilt"]) {
    const coarse = fixture.channels.find(
      (channel) => channel.type === `${axis}-coarse`,
    );
    const fine = fixture.channels.find(
      (channel) => channel.type === `${axis}-fine`,
    );
    if (coarse && fine) pairs.push(wordRule(fixture, axis, coarse, fine));
  }
  return pairs;
}

export function createGaragePatch(scene, readFixture) {
  if (!scene?.room || !Array.isArray(scene.fixtures)) {
    throw new Error("Expected a garage scene with room and fixtures");
  }
  if (typeof readFixture !== "function") {
    throw new Error("Expected a fixture reader");
  }

  const occupied = new Set();
  const fixtures = scene.fixtures.map((source) => {
    const universe = integer(source.universe, `universe for ${source.name}`);
    const address = integer(source.address, `address for ${source.name}`);
    if (universe < 1 || address < 1 || address > 512) {
      throw new Error(`Invalid patch for ${source.name}`);
    }

    let parsed;
    if (source.kind === "pixels") parsed = pixelMode(source);
    else {
      if (!source.file) throw new Error(`Missing QXF fixture file for ${source.name}`);
      const xml = readFixture(source.file);
      if (typeof xml !== "string") {
        throw new Error(`Fixture reader did not return QXF text for ${source.file}`);
      }
      parsed = parseQxf(xml, source.mode);
    }
    if (!parsed.channels.length || address + parsed.channels.length - 1 > 512) {
      throw new Error(`Invalid mode footprint for ${source.name}`);
    }

    const fixture = {
      ...source,
      pose: poseOf(source),
      channelStart: (universe - 1) * 512 + address - 1,
      manufacturer: parsed.manufacturer,
      model: parsed.model,
      qxfType: parsed.type,
      physical: parsed.physical,
      heads: parsed.heads,
      channels: [],
    };
    fixture.channels = parsed.channels
      .map((channel) => canonicalChannel(channel, fixture))
      .sort((a, b) => a.offset - b.offset);

    for (const channel of fixture.channels) {
      if (
        !Number.isInteger(channel.offset) ||
        channel.offset < 0 ||
        channel.offset !== fixture.channels.indexOf(channel)
      ) {
        throw new Error(`Non-contiguous channel offsets for ${source.name}`);
      }
      const key = `${channel.universe}.${channel.address}`;
      if (occupied.has(key)) throw new Error(`Overlapping address ${key}`);
      occupied.add(key);
    }
    return fixture;
  });

  const channels = fixtures
    .flatMap((fixture) => fixture.channels)
    .sort((a, b) => a.channel - b.channel);
  const pairs = fixtures.flatMap(pairsFor).sort((a, b) => {
    const first = a.channels[0] - b.channels[0];
    return first || a.id.localeCompare(b.id);
  });

  return {
    room: { ...scene.room },
    fixtures,
    channels,
    pairs,
    channelCount:
      Math.max(0, ...channels.map((channel) => channel.universe)) * 512,
  };
}

