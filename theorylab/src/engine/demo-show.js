import { applyCommand } from "./commands.js";
import { computeFrame } from "./frame.js";
import { TIME_UNITS_PER_SECOND } from "./scheduler.js";
import { DARK_BYTES, PHRASES, phraseSamples } from "./garage-design.js";

export const DEMO_DURATION_MS = 600_000;
export const DEMO_BPM = 120;
export const BEATS_PER_BAR = 4;
const MS_PER_MINUTE = 60_000;
export const DEMO_BAR_COUNT =
  (DEMO_DURATION_MS / MS_PER_MINUTE * DEMO_BPM) / BEATS_PER_BAR;
const MS_PER_BEAT = MS_PER_MINUTE / DEMO_BPM;
const MOVER_SWEEP_ID = "mover-sweep";
const RED_BOOST_ID = "red-boost";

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
  const looks = [...phraseLooks(resolver), moverSweepLook(resolver), redBoostLook(resolver)];
  let startBeat = 0;
  const cues = PHRASES.map((phrase) => {
    const cue = {
      id: `demo-cue-${phrase.id}`,
      name: phrase.name,
      atMs: startBeat * MS_PER_BEAT,
      lookIds: [`demo-${phrase.id}`],
    };
    startBeat += phrase.bars * BEATS_PER_BAR;
    return cue;
  });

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

const SAMPLE_BEATS = 2;

// Each phrase is one sequence look: a curve per channel through its samples.
function phraseLooks(at) {
  let previousEnd = DARK_BYTES;
  return PHRASES.map((phrase) => {
    const samples = phraseSamples(phrase, previousEnd, SAMPLE_BEATS);
    previousEnd = samples.at(-1);
    const durationBeats = phrase.bars * BEATS_PER_BAR + 1;
    const knots = (pick) => compressKnots(samples.map((sample) => ({ atBeat: sample.atBeat, value: pick(sample) })));
    return {
      id: `demo-${phrase.id}`,
      name: phrase.name,
      kind: "sequence",
      color: "#20b2c9",
      plan: {
        kind: "sequence",
        curves: [
          ...samples[0].bytes.map(([id, offset], i) => ({
            name: `${id} ${offset}`,
            channel: at(id, offset),
            durationBeats,
            knots: knots((sample) => sample.bytes[i][2]),
          })),
          ...samples[0].words.map(([id, offset], i) => ({
            name: `${id} ${offset} word`,
            channels: [at(id, offset), at(id, offset + 1)],
            word: true,
            durationBeats,
            knots: knots((sample) => sample.words[i][2]),
          })),
        ],
      },
    };
  });
}

// Linear knots between samples; a run of equal values keeps only its ends. The last knot holds.
function compressKnots(points) {
  const kept = points.filter(
    (point, i) => i === 0 || i === points.length - 1 || point.value !== points[i - 1].value || point.value !== points[i + 1].value,
  );
  return kept.map((point, i) => ({ ...point, curve: i === kept.length - 1 ? "hold" : "linear" }));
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

function clampTime(timeMs) {
  const value = Number(timeMs);
  if (Number.isNaN(value)) return 0;
  if (value === Number.POSITIVE_INFINITY) return DEMO_DURATION_MS;
  if (value === Number.NEGATIVE_INFINITY) return 0;
  return Math.max(0, Math.min(DEMO_DURATION_MS, value));
}
