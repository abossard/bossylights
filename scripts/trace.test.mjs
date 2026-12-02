import assert from "node:assert/strict";
import { test } from "node:test";
import { NOTE, apiVersion, begin, fileName, stamp, step, traceFolder, utcOffset } from "./trace.mjs";

const T = "21:03:04.123";
const at = (frame, text) => `${T} frame=${frame} ${text}`;

// The wire shapes of ui/src/engine-api.ts, only the fields that the trace reads.
const running = { universes: { first: 4, count: 1 }, rate: "30", status: "Running", counters: { accepted: 10, dropped: 0, failed: 0, off_beat: 0 } };
const ddp = { Kind: { kind: { Ddp: { address: "127.0.0.1:4048", color: "Rgb" } }, universes: { first: 4, count: 1 } } };
const pixel = { fixture: 3, name: "Pixel", maker: "", model: "", mode: "", universe: 4, address: 1, channels: 3 };
const red = { look: 13, name: "Red", step: { target: { Fixture: { fixture: 3 } }, values: { intensity: 65535 } } };
const play = { play: { slot: 0, generation: 2 }, look: 13, rank: "Manual", state: "Playing", start: 0 };
// The wire sends every one of the 16 output slots, `null` where there is none.
const slots = () => Array(16).fill(null);
const state = (frame) => ({ frame, blackout: false, blackout_hold: { latched: false, holders: 0 }, master: 255, outputs: slots(), plays: [] });
const picture = (edit = () => {}) => {
  const m = { state: state(100), project: { outputs: slots() }, patch: [], groups: [], looks: [], show: "None", universes: [[0, 0, 0, 0], [0, 0]], lights: [] };
  edit(m);
  return { Picture: m };
};
const changed = (edit = () => {}) => {
  const m = { state: state(101), project: { outputs: slots() }, patch: null, groups: null, looks: null, show: "None", channels: [], lights: [] };
  edit(m);
  return { Changed: m };
};
const health = (events, missed) => ({ Health: { health: {}, events, missed } });

const checking = begin("127.0.0.1:7744", 16, "+01:00");
const connecting = { ...checking, name: "connecting" };
const waiting = { ...checking, name: "waiting" };
const tracingFrom = (p) => step(waiting, p, T).state;
const tracing = tracingFrom(picture((m) => {
  m.state.outputs[12] = running;
  m.project.outputs[12] = ddp;
}));
const ended = { ...checking, name: "ended" };
const totals = at(100, "output 13 total accepted=10 dropped=0 failed=0 off_beat=0");

// plans/506.md part 2, the session: [state, event, next state, lines, act]. 35 cells.
const sessionCases = [
  ["checking", checking, { version: 16 }, "connecting", [], "open"],
  ["checking", checking, { version: 15 }, "ended", [at("-", "end engine speaks API 15, this trace 16")], { exit: 1 }],
  ["checking", checking, "open", "checking", [], null],
  ["checking", checking, picture(), "checking", [], null],
  ["checking", checking, changed(), "checking", [], null],
  ["checking", checking, health([], 0), "checking", [], null],
  ["checking", checking, "close", "ended", [at("-", "end no engine at 127.0.0.1:7744")], { exit: 1 }],
  ["checking", checking, "stop", "ended", [at("-", "end stopped")], { exit: 0 }],
  ["connecting", connecting, { version: 16 }, "connecting", [], null],
  ["connecting", connecting, "open", "waiting", [], "subscribe"],
  ["connecting", connecting, picture(), "connecting", [], null],
  ["connecting", connecting, changed(), "connecting", [], null],
  ["connecting", connecting, health([], 0), "connecting", [], null],
  ["connecting", connecting, "close", "ended", [at("-", "end no engine at 127.0.0.1:7744")], { exit: 1 }],
  ["connecting", connecting, "stop", "ended", [at("-", "end stopped")], { exit: 0 }],
  ["waiting", waiting, { version: 16 }, "waiting", [], null],
  ["waiting", waiting, "open", "waiting", [], null],
  ["waiting", waiting, picture(), "tracing", [at(100, "start engine=127.0.0.1:7744 api=16 utc=+01:00"), at(100, "blackout off"), at(100, "latch off holders=0"), at(100, "master 255"), at(100, "show None")], null],
  ["waiting", waiting, changed(), "waiting", [], null],
  ["waiting", waiting, health(["OutputLost"].map((event) => ({ output: 13, generation: 1, at_ms: 5, event })), 0), "waiting", [at("-", "health output=13 OutputLost")], null],
  ["waiting", waiting, "close", "ended", [at("-", "end engine closed")], { exit: 1 }],
  ["waiting", waiting, "stop", "ended", [at("-", "end stopped")], { exit: 0 }],
  ["tracing", tracing, { version: 16 }, "tracing", [], null],
  ["tracing", tracing, "open", "tracing", [], null],
  ["tracing", tracing, picture(), "tracing", [at(100, "start engine=127.0.0.1:7744 api=16 utc=+01:00"), at(100, "blackout off"), at(100, "latch off holders=0"), at(100, "master 255"), at(100, "show None")], null],
  ["tracing", tracing, changed((m) => { m.state.outputs[12] = running; m.project.outputs[12] = ddp; }), "tracing", [], null],
  ["tracing", tracing, health([{ output: 13, generation: 1, at_ms: 5, event: "OutputLost" }], 0), "tracing", [at(100, "health output=13 OutputLost")], null],
  ["tracing", tracing, "close", "ended", [totals, at(100, "end engine closed")], { exit: 1 }],
  ["tracing", tracing, "stop", "ended", [totals, at(100, "end stopped")], { exit: 0 }],
  ["ended", ended, { version: 16 }, "ended", [], null],
  ["ended", ended, "open", "ended", [], null],
  ["ended", ended, picture(), "ended", [], null],
  ["ended", ended, changed(), "ended", [], null],
  ["ended", ended, health([], 3), "ended", [], null],
  ["ended", ended, "close", "ended", [], null],
  ["ended", ended, "stop", "ended", [], null],
];
for (const [name, from, event, next, lines, act] of sessionCases) {
  test(`${name}, ${JSON.stringify(event).slice(0, 40)}: to ${next}`, () => {
    const result = step(from, event, T);
    assert.equal(result.state.name, next);
    assert.deepEqual(result.lines, lines);
    assert.deepEqual(result.act, act);
  });
}

// plans/506.md part 2, the lines: [row, the picture before, the Changed after, lines]
const lineCases = [
  ["P1", picture(), changed((m) => { m.state.plays = [play]; }), ["play 0.2 started look=13 rank=Manual state=Playing"]],
  ["P2", picture((m) => { m.state.plays = [play]; }), changed(), ["play 0.2 ended look=13"]],
  ["P3", picture((m) => { m.state.plays = [play]; }), changed((m) => { m.state.plays = [{ ...play, state: { Waiting: { beat: 4 } } }]; }), ["play 0.2 Waiting(beat=4) look=13"]],
  ["B1", picture(), changed((m) => { m.state.blackout = true; }), ["blackout on"]],
  ["B2", picture(), changed((m) => { m.state.blackout_hold = { latched: true, holders: 1 }; }), ["latch on holders=1"]],
  ["B2, holders only", picture(), changed((m) => { m.state.blackout_hold = { latched: false, holders: 2 }; }), ["latch off holders=2"]],
  ["M", picture(), changed((m) => { m.state.master = 128; }), ["master 128"]],
  ["X1", picture(), changed((m) => { m.patch = [pixel]; }), ['patch 3 added name="Pixel" at=u4/1']],
  ["X2", picture((m) => { m.patch = [pixel]; }), changed((m) => { m.patch = []; }), ['patch 3 removed name="Pixel"']],
  ["X3", picture((m) => { m.patch = [pixel]; }), changed((m) => { m.patch = [{ ...pixel, address: 7 }]; }), ['patch 3 name="Pixel" at=u4/7']],
  ["X3, renamed", picture((m) => { m.patch = [pixel]; }), changed((m) => { m.patch = [{ ...pixel, name: "Strip" }]; }), ['patch 3 name="Strip" at=u4/1']],
  ["X3, other universe", picture((m) => { m.patch = [pixel]; }), changed((m) => { m.patch = [{ ...pixel, universe: 2 }]; }), ['patch 3 name="Pixel" at=u2/1']],
  ["X, K, G: null keeps the last", picture((m) => { m.patch = [pixel]; m.looks = [red]; m.groups = [{ name: "Front", members: [] }]; }), changed(), []],
  ["K1", picture(), changed((m) => { m.looks = [red]; }), ['look 13 saved name="Red"']],
  ["K2", picture((m) => { m.looks = [red]; }), changed((m) => { m.looks = []; }), ['look 13 removed name="Red"']],
  ["K3", picture((m) => { m.looks = [red]; }), changed((m) => { m.looks = [{ ...red, name: "Deep red" }]; }), ['look 13 changed name="Deep red"']],
  ["G", picture(), changed((m) => { m.groups = [{ name: "Front", members: [] }, { name: "Back", members: [] }]; }), ['groups 2 names="Front","Back"']],
  ["G, the same", picture((m) => { m.groups = [{ name: "Front", members: [] }]; }), changed((m) => { m.groups = [{ name: "Front", members: [] }]; }), []],
  ["F", picture(), changed((m) => { m.show = { LeftAlone: { why: { Broken: { line: 3, column: 9 } } } }; }), ["show LeftAlone(why=Broken(line=3,column=9))"]],
  ["O1", picture(), changed((m) => { m.project.outputs[12] = ddp; }), ["output 13 added kind=Ddp(address=127.0.0.1:4048,color=Rgb) universes=4+1"]],
  ["O2", picture((m) => { m.project.outputs[12] = ddp; m.state.outputs[12] = running; }), changed(), ["output 13 gone"]],
  ["O2, still in the state", picture((m) => { m.project.outputs[12] = ddp; m.state.outputs[12] = running; }), changed((m) => { m.state.outputs[12] = running; }), ["output 13 gone"]],
  ["O2, only in the project", picture((m) => { m.project.outputs[12] = { Attached: { universes: { first: 2, count: 1 } } }; }), changed(), ["output 13 gone"]],
  ["O1, attached", picture(), changed((m) => { m.project.outputs[12] = { Attached: { universes: { first: 2, count: 1 } } }; }), ["output 13 added kind=Attached universes=2+1"]],
  ["O4", picture((m) => { m.project.outputs[12] = ddp; }), changed((m) => { m.project.outputs[12] = { Kind: { kind: { DmxUsbPro: { adapter: 0 } }, universes: { first: 1, count: 1 } } }; }), ["output 13 set kind=DmxUsbPro(adapter=0) universes=1+1"]],
  ["O3, appears", picture((m) => { m.project.outputs[12] = ddp; }), changed((m) => { m.project.outputs[12] = ddp; m.state.outputs[12] = running; }), ["output 13 status=Running rate=30 accepted=10 dropped=0 failed=0"]],
  ["O3, status", picture((m) => { m.project.outputs[12] = ddp; m.state.outputs[12] = running; }), changed((m) => { m.project.outputs[12] = ddp; m.state.outputs[12] = { ...running, status: { Reconnecting: { failures: 2 } }, counters: { ...running.counters, failed: 2 } }; }), ["output 13 status=Reconnecting(failures=2) rate=30 accepted=10 dropped=0 failed=2"]],
  ["O3, more failures", picture((m) => { m.project.outputs[12] = ddp; m.state.outputs[12] = { ...running, status: { Reconnecting: { failures: 2 } } }; }), changed((m) => { m.project.outputs[12] = ddp; m.state.outputs[12] = { ...running, status: { Reconnecting: { failures: 3 } } }; }), []],
  ["O3, rate", picture((m) => { m.project.outputs[12] = ddp; m.state.outputs[12] = running; }), changed((m) => { m.project.outputs[12] = ddp; m.state.outputs[12] = { ...running, rate: "44" }; }), ["output 13 status=Running rate=44 accepted=10 dropped=0 failed=0"]],
  ["O3, gone from the state only", picture((m) => { m.project.outputs[12] = ddp; m.state.outputs[12] = running; }), changed((m) => { m.project.outputs[12] = ddp; }), ["output 13 status=none"]],
  ["L", picture(), changed((m) => { m.channels = [{ universe: 4, address: 2, value: 0 }, { universe: 1, address: 5, value: 9 }, { universe: 4, address: 1, value: 255 }]; }), ["held u1 5=9", "held u4 1=255 2=0"]],
  ["D", picture(), changed((m) => { m.lights = [{ light: 3, intensity: 40000, colour: { red: 65535, green: 0, blue: 0 } }, { light: 4, intensity: null, colour: null }]; }), ["light 3 intensity=40000 colour=65535,0,0", "light 4 intensity=- colour=-"]],
  ["E", picture((m) => { m.project.outputs[12] = ddp; m.state.outputs[12] = running; }), changed((m) => { m.project.outputs[12] = ddp; m.state.outputs[12] = { ...running, counters: { ...running.counters, accepted: 11 } }; }), []],
  ["order", picture(), changed((m) => {
    m.channels = [{ universe: 4, address: 1, value: 255 }];
    m.lights = [{ light: 3, intensity: 1, colour: null }];
    m.project.outputs[12] = ddp;
    m.show = "Kept";
    m.groups = [{ name: "Front", members: [] }];
    m.looks = [red];
    m.patch = [pixel];
    m.state.master = 9;
    m.state.blackout_hold = { latched: true, holders: 0 };
    m.state.blackout = true;
    m.state.plays = [play];
  }), [
    "play 0.2 started look=13 rank=Manual state=Playing",
    "blackout on",
    "latch on holders=0",
    "master 9",
    'patch 3 added name="Pixel" at=u4/1',
    'look 13 saved name="Red"',
    'groups 1 names="Front"',
    "show Kept",
    "output 13 added kind=Ddp(address=127.0.0.1:4048,color=Rgb) universes=4+1",
    "held u4 1=255",
    "light 3 intensity=1 colour=-",
  ]],
];
for (const [row, before, after, lines] of lineCases) {
  test(`row ${row}`, () => assert.deepEqual(step(tracingFrom(before), after, T).lines, lines.map((line) => at(101, line))));
}

// [row, the Health message, lines]
const healthCases = [
  ["H1", health([{ output: 13, generation: 1, at_ms: 5, event: { RunningLate: { reason: "Both" } } }, { output: 2, generation: 1, at_ms: 9, event: { Recovered: { reason: "OutputAvailable" } } }], 0), ["health output=13 RunningLate(reason=Both)", "health output=2 Recovered(reason=OutputAvailable)"]],
  ["H2", health([], 3), ["health missed=3 events"]],
  ["H2, one", health([], 1), ["health missed=1 events"]],
  ["H2, none missed", health([], 0), []],
];
for (const [row, message, lines] of healthCases) {
  test(`row ${row}`, () => assert.deepEqual(step(tracingFrom(picture()), message, T).lines, lines.map((line) => at(100, line))));
}

test("row S: a picture lists what is already there", () => {
  const start = picture((m) => {
    m.state.plays = [play];
    m.patch = [pixel];
    m.looks = [red];
    m.project.outputs[12] = ddp;
    m.state.outputs[12] = running;
    m.universes = [[0, 0, 0, 0], [0, 7]];
    m.lights = [{ light: 3, intensity: 1, colour: null }];
  });
  assert.deepEqual(step(waiting, start, T).lines, [
    "start engine=127.0.0.1:7744 api=16 utc=+01:00",
    "play 0.2 started look=13 rank=Manual state=Playing",
    "blackout off",
    "latch off holders=0",
    "master 255",
    'patch 3 added name="Pixel" at=u4/1',
    'look 13 saved name="Red"',
    "show None",
    "output 13 added kind=Ddp(address=127.0.0.1:4048,color=Rgb) universes=4+1",
    "output 13 status=Running rate=30 accepted=10 dropped=0 failed=0",
    "held u2 2=7",
    "light 3 intensity=1 colour=-",
  ].map((line) => at(100, line)));
});

test("the first line says what the trace cannot see", () => {
  assert.equal(NOTE, "note this trace is a client of the engine. It sees changes of state, not the commands or refusals of other clients, not each frame (about 11 ms merge). No Mixer bytes: they come with #510");
});

// [where, environment, platform, home, folder]
const folderCases = [
  ["BOSSYLIGHTS_DATA_DIR", { BOSSYLIGHTS_DATA_DIR: "/tmp/data" }, "darwin", "/Users/a", "/tmp/data/traces"],
  ["macOS", {}, "darwin", "/Users/a", "/Users/a/Library/Application Support/app.bossylights.desk/traces"],
  ["Linux", {}, "linux", "/home/a", "/home/a/.local/share/app.bossylights.desk/traces"],
  ["Linux, XDG_DATA_HOME", { XDG_DATA_HOME: "/data" }, "linux", "/home/a", "/data/app.bossylights.desk/traces"],
  ["Windows", { APPDATA: "C:\\Users\\a\\AppData\\Roaming" }, "win32", "C:\\Users\\a", "C:\\Users\\a\\AppData\\Roaming\\app.bossylights.desk\\traces"],
];
for (const [where, env, platform, home, folder] of folderCases) {
  test(`the folder on ${where}`, () => assert.equal(traceFolder(env, platform, home), folder));
}

// [UTC time, minutes east of UTC, line time, file name, offset]
const timeCases = [
  ["2026-12-02T20:03:04.123Z", 60, "21:03:04.123", "trace-2026-12-02_21-03-04.log", "+01:00"],
  ["2026-12-02T23:30:00.005Z", 60, "00:30:00.005", "trace-2026-12-03_00-30-00.log", "+01:00"],
  ["2026-12-02T02:00:00.000Z", -330, "20:30:00.000", "trace-2026-12-01_20-30-00.log", "-05:30"],
];
for (const [utc, east, time, name, offset] of timeCases) {
  test(`${utc} at ${offset}`, () => {
    const date = new Date(utc);
    assert.equal(stamp(date, east), time);
    assert.equal(fileName(date, east), name);
    assert.equal(utcOffset(east), offset);
  });
}

// [the text of engine-api.ts, version]
const versionCases = [
  ["export const API_VERSION = 16;", 16],
  ["/** x */\nexport const API_VERSION = 7;\n", 7],
  ["no version here", null],
];
for (const [text, version] of versionCases) {
  test(`API version of ${JSON.stringify(text)}`, () => assert.equal(apiVersion(text), version));
}
