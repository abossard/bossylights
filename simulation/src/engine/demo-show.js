import { applyCommand } from "./commands.js";
import { computeFrame } from "./frame.js";
import { TIME_UNITS_PER_SECOND } from "./scheduler.js";

export const DEMO_DURATION_MS = 600_000;
export const DEMO_BPM = 120;
export const BEATS_PER_BAR = 4;
const MS_PER_MINUTE = 60_000;
export const DEMO_BAR_COUNT =
  (DEMO_DURATION_MS / MS_PER_MINUTE * DEMO_BPM) / BEATS_PER_BAR;
const MS_PER_BEAT = MS_PER_MINUTE / DEMO_BPM;
const MOVER_SWEEP_ID = "mover-sweep";
const RED_BOOST_ID = "red-boost";

const SECTIONS = [
  {
    id: "warmup",
    name: "Warmup",
    atMs: 0,
    colors: {
      hero: [176, 82, 34, 42],
      heroDimmer: 118,
      haze: 28,
      uv: 42,
      ball: [52, 18, 116, 8],
      ballMaster: 74,
      frost: [68, 16, 48, 28, 22],
      strips: [
        [[64, 18, 8, 0], [64, 62, 16, 4]],
        [[8, 52, 18, 0], [22, 64, 26, 8]],
        [[10, 22, 64, 0], [34, 18, 84, 4]],
        [[48, 12, 58, 0], [70, 24, 42, 8]],
      ],
    },
  },
  {
    id: "build",
    name: "Build",
    atMs: 2_000,
    colors: {
      hero: [208, 54, 18, 72],
      heroDimmer: 154,
      haze: 34,
      uv: 68,
      ball: [96, 26, 168, 12],
      ballMaster: 104,
      frost: [92, 24, 72, 50, 40],
      strips: [
        [[96, 8, 12, 0], [144, 36, 18, 8]],
        [[20, 84, 36, 0], [28, 124, 54, 12]],
        [[20, 32, 118, 0], [72, 30, 164, 10]],
        [[92, 16, 96, 0], [142, 30, 112, 14]],
      ],
    },
  },
  {
    id: "amber-lift",
    name: "Amber Lift",
    atMs: 30_000,
    colors: {
      hero: [232, 112, 24, 104],
      heroDimmer: 180,
      haze: 42,
      uv: 84,
      ball: [188, 52, 24, 44],
      ballMaster: 132,
      frost: [130, 48, 16, 76, 58],
      strips: [
        [[172, 44, 8, 6], [248, 118, 24, 26]],
        [[92, 88, 18, 10], [188, 142, 32, 30]],
        [[28, 82, 130, 0], [34, 138, 198, 12]],
        [[128, 26, 102, 4], [210, 54, 142, 20]],
      ],
    },
  },
  {
    id: "garage-groove",
    name: "Garage Groove",
    atMs: 62_000,
    colors: {
      hero: [34, 192, 210, 128],
      heroDimmer: 198,
      haze: 46,
      uv: 96,
      ball: [12, 182, 226, 56],
      ballMaster: 148,
      frost: [18, 128, 176, 92, 82],
      strips: [
        [[16, 164, 144, 4], [38, 230, 186, 22]],
        [[10, 104, 210, 4], [24, 166, 248, 24]],
        [[92, 18, 196, 8], [148, 34, 230, 28]],
        [[24, 132, 154, 8], [70, 190, 204, 36]],
      ],
    },
  },
  {
    id: "beam-break",
    name: "Beam Break",
    atMs: 126_000,
    colors: {
      hero: [20, 66, 232, 96],
      heroDimmer: 166,
      haze: 38,
      uv: 108,
      ball: [116, 18, 198, 26],
      ballMaster: 118,
      frost: [24, 38, 122, 58, 48],
      strips: [
        [[44, 18, 112, 0], [112, 28, 184, 12]],
        [[18, 44, 128, 0], [42, 82, 218, 14]],
        [[76, 10, 150, 4], [164, 18, 224, 20]],
        [[12, 76, 126, 0], [28, 142, 192, 18]],
      ],
    },
  },
  {
    id: "electric-rain",
    name: "Electric Rain",
    atMs: 224_000,
    colors: {
      hero: [52, 226, 178, 144],
      heroDimmer: 218,
      haze: 52,
      uv: 92,
      ball: [28, 202, 176, 72],
      ballMaster: 164,
      frost: [32, 154, 116, 110, 88],
      strips: [
        [[12, 128, 92, 8], [42, 220, 156, 42]],
        [[8, 176, 126, 10], [32, 246, 194, 48]],
        [[22, 94, 172, 6], [44, 158, 238, 38]],
        [[36, 156, 142, 12], [64, 218, 196, 52]],
      ],
    },
  },
  {
    id: "deep-blue",
    name: "Deep Blue",
    atMs: 320_000,
    colors: {
      hero: [28, 34, 198, 84],
      heroDimmer: 148,
      haze: 36,
      uv: 112,
      ball: [26, 24, 172, 18],
      ballMaster: 102,
      frost: [18, 24, 124, 44, 38],
      strips: [
        [[8, 18, 98, 0], [32, 34, 168, 8]],
        [[6, 52, 128, 0], [20, 92, 208, 12]],
        [[28, 20, 146, 2], [76, 36, 220, 18]],
        [[12, 48, 112, 0], [36, 104, 176, 16]],
      ],
    },
  },
  {
    id: "sunrise-run",
    name: "Sunrise Run",
    atMs: 416_000,
    colors: {
      hero: [244, 96, 52, 132],
      heroDimmer: 226,
      haze: 48,
      uv: 78,
      ball: [228, 52, 84, 64],
      ballMaster: 174,
      frost: [184, 52, 40, 124, 98],
      strips: [
        [[184, 34, 20, 10], [255, 86, 34, 34]],
        [[224, 102, 18, 14], [255, 168, 48, 42]],
        [[112, 32, 164, 8], [202, 58, 212, 28]],
        [[168, 42, 96, 12], [246, 84, 138, 38]],
      ],
    },
  },
  {
    id: "last-light",
    name: "Last Light",
    atMs: 520_000,
    colors: {
      hero: [94, 56, 142, 72],
      heroDimmer: 108,
      haze: 24,
      uv: 54,
      ball: [72, 30, 126, 24],
      ballMaster: 78,
      frost: [42, 28, 82, 46, 42],
      strips: [
        [[62, 16, 52, 4], [124, 32, 82, 14]],
        [[26, 54, 84, 2], [58, 98, 142, 18]],
        [[42, 20, 96, 4], [86, 38, 154, 16]],
        [[68, 24, 72, 4], [116, 42, 104, 20]],
      ],
    },
  },
];

export function demoPosition(timeMs) {
  const atMs = clampTime(timeMs);
  if (atMs >= DEMO_DURATION_MS) {
    return { bar: DEMO_BAR_COUNT, beat: BEATS_PER_BAR };
  }
  const beatIndex = Math.floor(atMs / MS_PER_BEAT);
  return {
    bar: Math.floor(beatIndex / BEATS_PER_BAR) + 1,
    beat: (beatIndex % BEATS_PER_BAR) + 1,
  };
}

export function createDemoState(patch) {
  const resolver = channelResolver(patch);
  const looks = [
    ...SECTIONS.map((section) =>
      baseLook(
        `demo-${section.id}`,
        `${section.name} Base`,
        section.colors,
        resolver,
      ),
    ),
    moverSweepLook(resolver),
    redBoostLook(resolver),
  ];
  const cues = SECTIONS.map((section) => ({
    id: `demo-cue-${section.id}`,
    name: section.name,
    atMs: section.atMs,
    lookIds: [`demo-${section.id}`, MOVER_SWEEP_ID],
  })).sort((left, right) => left.atMs - right.atMs || left.id.localeCompare(right.id));

  const channels = (patch.channels ?? []).map((channel) => ({
    ...channel,
    ...(Array.isArray(channel.follows)
      ? { follows: [...channel.follows] }
      : {}),
  }));
  const pairs = (patch.pairs ?? []).map((pair) => ({
    ...pair,
    channels: [...pair.channels],
    ...(Array.isArray(pair.follows) ? { follows: [...pair.follows] } : {}),
  }));
  const state = {
    project: {
      ...patch,
      id: "garage-demo",
      name: "Garage Demo",
      durationMs: DEMO_DURATION_MS,
      barCount: DEMO_BAR_COUNT,
      fixtureCount: (patch.fixtures ?? []).length,
      fixtures: (patch.fixtures ?? []).map((fixture) => ({ ...fixture })),
      channels,
      pairs,
      channelCount:
        patch.channelCount ??
        channels.reduce(
          (count, channel) => Math.max(count, channel.channel + 1),
          0,
        ),
      looks,
      cues,
      pads: [
        {
          id: "pad-red-boost",
          label: "Red Boost",
          lookId: RED_BOOST_ID,
          color: "#ff4d67",
        },
      ],
      matrices: [],
      scripts: [],
      outputs: [...(patch.outputs ?? [])],
    },
    performance: {
      tick: 0,
      timeUnits: 0,
      timeMs: 0,
      elapsedMs: 0,
      beat: 0,
      bpm: DEMO_BPM,
      beatsPerBar: BEATS_PER_BAR,
      barCount: DEMO_BAR_COUNT,
      position: demoPosition(0),
      ended: false,
      clockFeed: "internal",
      clockConnected: true,
      clockFeeds: [],
      tapTimes: [],
      timecodeOffsetUnits: 0,
      live: false,
      nextId: 1,
      master: 255,
      blackout: { latched: false, holders: [] },
      identify: { active: false, channels: [] },
      modifiers: [],
      plays: [],
      manualOffers: [],
      activeScripts: [],
      recording: { enabled: false, startedAtMs: 0, commands: [] },
      replay: {
        active: false,
        startedAtMs: 0,
        cursor: 0,
        commands: [],
      },
      commandLog: [],
      outputStates: [],
    },
    frame: null,
    trace: {
      tick: 0,
      timeMs: 0,
      beat: 0,
      sentOutputs: [],
    },
  };

  return seekDemo(state, 0);
}

export function seekDemo(state, timeMs) {
  const atMs = clampTime(timeMs);
  const beat = (atMs / MS_PER_MINUTE) * DEMO_BPM;
  const cue = cueAt(state.project.cues, atMs);
  const plays = [
    ...(state.performance.plays ?? [])
      .filter((play) => play.demoCue !== true)
      .map((play) => phasePlay(play, beat)),
    ...cuePlays(cue, state.project.looks),
  ];
  const position = demoPosition(atMs);
  const next = {
    ...state,
    performance: {
      ...state.performance,
      tick: (state.performance.tick ?? 0),
      timeUnits: Math.round((atMs * TIME_UNITS_PER_SECOND) / 1_000),
      timeMs: atMs,
      elapsedMs: atMs,
      beat,
      bpm: DEMO_BPM,
      beatsPerBar: BEATS_PER_BAR,
      barCount: DEMO_BAR_COUNT,
      position,
      ended: atMs >= DEMO_DURATION_MS,
      plays,
    },
    trace: {
      ...state.trace,
      tick: state.performance.tick ?? 0,
      timeMs: atMs,
      beat,
      sentOutputs: [],
    },
  };
  return {
    ...next,
    frame: computeFrame(next),
  };
}

export function dispatchDemo(state, command) {
  if (command?.type === "SeekDemo") {
    return { state: seekDemo(state, command.timeMs), refused: null };
  }

  const result = applyCommand(state, command);
  if (result.refused) {
    return result;
  }

  let next = result.state;
  if (command.type === "StartLook") {
    const startedId = `play-${state.performance.nextId}`;
    next = {
      ...next,
      performance: {
        ...next.performance,
        plays: next.performance.plays.map((play) =>
          play.id === startedId
            ? {
                ...play,
                startedBeat: play.launchBeat ?? state.performance.beat,
                state:
                  play.launchBeat > state.performance.beat
                    ? "waiting"
                    : "playing",
              }
            : play,
        ),
      },
    };
  }
  return {
    state: seekDemo(next, next.performance.timeMs),
    refused: null,
  };
}

function cueAt(cues, timeMs) {
  let active = null;
  for (const cue of [...(cues ?? [])].sort((a, b) => a.atMs - b.atMs)) {
    if (cue.atMs > timeMs) break;
    active = cue;
  }
  return active;
}

function cuePlays(cue, looks) {
  if (!cue) return [];
  const knownLooks = new Set(looks.map((look) => look.id));
  return cue.lookIds
    .filter((lookId) => knownLooks.has(lookId))
    .map((lookId) => ({
      id: `demo-play-${cue.id}-${lookId}`,
      cueId: cue.id,
      demoCue: true,
      lookId,
      rank: "show",
      startedAt: cue.atMs,
      startedBeat: (cue.atMs / MS_PER_MINUTE) * DEMO_BPM,
      launchBeat: (cue.atMs / MS_PER_MINUTE) * DEMO_BPM,
      state: "playing",
      flash: false,
    }));
}

function phasePlay(play, beat) {
  if (play.state === "kept") return play;
  const launchBeat = play.launchBeat ?? play.startedBeat ?? 0;
  return {
    ...play,
    state: launchBeat > beat ? "waiting" : "playing",
  };
}

function baseLook(id, name, colors, at) {
  const values = [];
  add(values, at("hero", 13), colors.heroDimmer);
  add(values, at("hero", 15), colors.hero[0]);
  add(values, at("hero", 16), colors.hero[1]);
  add(values, at("hero", 17), colors.hero[2]);
  add(values, at("hero", 18), colors.hero[3]);
  add(values, at("hazer", 0), colors.haze);
  add(values, at("thunder", 0), colors.uv);
  add(values, at("ball", 5), colors.ballMaster);
  for (let offset = 7; offset <= 46; offset += 4) {
    add(values, at("ball", offset), colors.ball[0]);
    add(values, at("ball", offset + 1), colors.ball[1]);
    add(values, at("ball", offset + 2), colors.ball[2]);
    add(values, at("ball", offset + 3), colors.ball[3]);
  }
  for (let offset = 0; offset < colors.frost.length; offset += 1) {
    add(values, at("frost", offset), colors.frost[offset]);
  }
  for (const [index, pair] of colors.strips.entries()) {
    addStrip(values, at(`strip${index + 1}`, 0), pair[0], pair[1]);
  }
  return {
    id,
    name,
    kind: "step",
    color: colors.heroToHex ?? rgbHex(colors.hero),
    plan: { kind: "step", values },
  };
}

function moverSweepLook(at) {
  return {
    id: MOVER_SWEEP_ID,
    name: "Mover Sweep",
    kind: "sequence",
    color: "#7ee7ff",
    plan: {
      kind: "sequence",
      curves: [
        {
          name: "Pan sweep peak",
          channels: [at("hero", 0), at("hero", 1)],
          word: true,
          durationBeats: 32,
          knots: [
            { atBeat: 0, value: 0x2800, curve: "linear" },
            { atBeat: 16, value: 0xd800, curve: "linear" },
            { atBeat: 32, value: 0x2800, curve: "hold" },
          ],
        },
        {
          name: "Tilt arc",
          channels: [at("hero", 2), at("hero", 3)],
          word: true,
          durationBeats: 32,
          knots: [
            { atBeat: 0, value: 0x3800, curve: "linear" },
            { atBeat: 8, value: 0x6400, curve: "linear" },
            { atBeat: 24, value: 0x4600, curve: "linear" },
            { atBeat: 32, value: 0x3800, curve: "hold" },
          ],
        },
      ],
    },
  };
}

function redBoostLook(at) {
  const values = [];
  const stripStart = at("strip1", 0);
  for (let pixel = 0; pixel < 80; pixel += 1) {
    add(values, stripStart + pixel * 4, 192);
  }
  return {
    id: RED_BOOST_ID,
    name: "Red Boost",
    kind: "step",
    color: "#ff4d67",
    plan: { kind: "step", values },
  };
}

function addStrip(values, start, from, to) {
  for (let pixel = 0; pixel < 80; pixel += 1) {
    const fraction = pixel / 79;
    for (let component = 0; component < 4; component += 1) {
      add(
        values,
        start + pixel * 4 + component,
        Math.round(from[component] + (to[component] - from[component]) * fraction),
      );
    }
  }
}

function add(values, channel, value) {
  values.push({ channel, value: Math.max(0, Math.min(255, value)) });
}

function channelResolver(patch) {
  const fixtures = patch.fixtures ?? [];
  const channels = patch.channels ?? [];
  return (fixtureSource, offset) => {
    const fixture = fixtures.find((candidate) =>
      fixtureSourceIds(candidate).includes(fixtureSource),
    );
    if (fixture) {
      const universe = Number(fixture.universe);
      const address = Number(fixture.address);
      const channelStart = Number(
        fixture.channelStart ?? fixture.startChannel,
      );
      if (Number.isInteger(channelStart) && channelStart >= 0) {
        return channelStart + offset;
      }
      if (
        Number.isInteger(universe) &&
        universe >= 1 &&
        Number.isInteger(address) &&
        address >= 1
      ) {
        return (universe - 1) * 512 + address - 1 + offset;
      }
    }
    const channel = channels.find(
      (candidate) =>
        candidate.offset === offset &&
        fixtureSourceIds(candidate).includes(fixtureSource),
    );
    if (channel) return channel.channel;
    throw new TypeError(
      `Garage patch is missing ${fixtureSource} channel offset ${offset}.`,
    );
  };
}

function fixtureSourceIds(item) {
  const values = [
    item.sourceId,
    item.fixtureSource,
    typeof item.source === "string" ? item.source : item.source?.id,
    item.fixtureId,
    item.id,
    item.nameId,
  ];
  return values.filter((value) => typeof value === "string");
}

function rgbHex(rgb) {
  return `#${rgb
    .slice(0, 3)
    .map((value) => Math.max(0, Math.min(255, value)).toString(16).padStart(2, "0"))
    .join("")}`;
}

function clampTime(timeMs) {
  const value = Number(timeMs);
  if (Number.isNaN(value)) return 0;
  if (value === Number.POSITIVE_INFINITY) return DEMO_DURATION_MS;
  if (value === Number.NEGATIVE_INFINITY) return 0;
  return Math.max(0, Math.min(DEMO_DURATION_MS, value));
}
