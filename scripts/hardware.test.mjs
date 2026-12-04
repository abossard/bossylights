import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  NAME,
  SET_OUTPUT,
  adapterReport,
  answerEvent,
  broken,
  dimmed,
  dmxOutStep,
  durationsFor,
  frameStep,
  holds,
  leftOver,
  leftOverReply,
  libraryStep,
  lightPlan,
  lightStep,
  noEngine,
  notEmpty,
  notFound,
  notRunning,
  outputPlan,
  setReply,
  startStep,
  waitStep,
  widget,
} from "./hardware.mjs";

// Duration inputs and results from plans/520.md. Each child has an invalid URL even without the preload.
const commands = ["adapter", "dmx-out", "light"];
const flags = ["seconds", "wait"];
const durationValues = [
  ["0", 0], ["-0", 0], ["0.25", 0.25], ["1", 1], [" 0.25 ", 0.25],
  ["1e-3", 0.001], ["0x10", 16], ["1e308", 1e308],
];
const invalidDurations = ["-1", "-0.25", "NaN", "Infinity", "-Infinity", "1e309", "", " \t ", "abc", "1s"];
const entry = fileURLToPath(new URL("./hardware-run.mjs", import.meta.url));
const preload = `data:text/javascript,${encodeURIComponent(`
  import { writeSync } from "node:fs";
  globalThis.WebSocket = class {
    constructor() {
      writeSync(2, "CONNECTION_ATTEMPT\\n");
      process.exit(97);
    }
  };
`)}`;

function probe(command, args, sentinel = true) {
  const result = spawnSync(process.execPath, [
    ...(sentinel ? ["--import", preload] : []), entry, ...(command ? [command] : []), "--engine=[", ...args,
  ], { encoding: "utf8", env: { ...process.env, NODE_OPTIONS: "" }, timeout: 30_000 });
  assert.ifError(result.error);
  assert.equal(result.signal, null);
  return result;
}

function assertHelp({ status, stdout, stderr }, code, command, flag) {
  const detail = `stdout:\n${stdout}\nstderr:\n${stderr}`;
  assert.equal(status, code, detail);
  assert.doesNotMatch(stderr, /CONNECTION_ATTEMPT/);
  const usages = [...stdout.matchAll(/^npm run hardware:([a-z-]+)/gm)].map((match) => match[1]);
  assert.deepEqual(usages, command ? [command] : commands, detail);
  if (flag) assert.match(stderr, new RegExp(`--${flag}.*finite number.*zero or more`));
  else assert.equal(stderr, "");
}

function assertAttempt(command, args) {
  const { status, stdout, stderr } = probe(command, args);
  assert.equal(status, 97, stdout + stderr);
  assert.equal(stderr, "CONNECTION_ATTEMPT\n");
  assert.equal(stdout, "");
}

test("duration CLI: the invalid address also stops a probe without the preload", () => {
  const { status, stdout, stderr } = probe("adapter", [], false);
  assert.equal(status, 1);
  assert.equal(stdout, "");
  assert.match(stderr, /invalid url/i);
  assert.doesNotMatch(stderr, /CONNECTION_ATTEMPT/);
});

for (const command of commands) {
  test(`duration CLI: ${command} with defaults reaches the sentinel`, () => assertAttempt(command, []));
  test(`duration CLI: ${command} with --help does not connect`, () => assertHelp(probe(command, ["--help"]), 0, command));
  for (const flag of flags) {
    for (const [text] of durationValues) {
      test(`duration CLI: ${command} accepts --${flag}=${JSON.stringify(text)}`, () =>
        assertAttempt(command, [`--${flag}=${text}`]));
    }
    const badArgs = [
      ...invalidDurations.map((text) => [`--${flag}=${text}`]),
      ...["-1", "-0.25", ""].map((text) => [`--${flag}`, text]),
      [`--${flag}`], [`--${flag}`, "--help"],
      [`--${flag}=abc`, `--${flag}=0`], [`--${flag}=0`, `--${flag}=abc`],
      [`--${flag}=abc`, "--help"],
    ];
    for (const args of badArgs) {
      test(`duration CLI: ${command} refuses ${JSON.stringify(args)}`, () =>
        assertHelp(probe(command, args), 1, command, flag));
    }
    test(`duration CLI: ${command} accepts two valid --${flag} values`, () =>
      assertAttempt(command, [`--${flag}`, "0", `--${flag}`, "0.25"]));
  }
}

const noCommandCases = [
  [["--help"], 0, undefined], [["--wait=0", "--help"], 0, undefined],
  [[], 1, undefined], [["--wait=0"], 1, undefined],
  [["--wait=abc"], 1, "wait"], [["--wait=abc", "--help"], 1, "wait"],
];
for (const [args, status, flag] of noCommandCases) {
  test(`duration CLI: no command, ${JSON.stringify(args)}`, () => assertHelp(probe(null, args), status, null, flag));
}

const durationToken = (name, value, inlineValue = true) => ({ kind: "option", name, value, inlineValue });
const defaultDurations = [
  ["adapter", { seconds: undefined, wait: 20 }],
  ["dmx-out", { seconds: 10, wait: 20 }],
  ["light", { seconds: 5, wait: 20 }],
];
for (const [command, expected] of defaultDurations) {
  test(`duration values: ${command} defaults`, () => assert.deepEqual(durationsFor(command, []), expected));
}

for (const flag of flags) {
  for (const [text, value] of durationValues) {
    test(`duration values: --${flag}=${JSON.stringify(text)}`, () =>
      assert.deepEqual(durationsFor("dmx-out", [durationToken(flag, text)]), { seconds: 10, wait: 20, [flag]: value }));
  }
  for (const text of invalidDurations) {
    test(`duration values: refuse --${flag}=${JSON.stringify(text)}`, () =>
      assert.deepEqual(durationsFor("dmx-out", [durationToken(flag, text)]), { invalid: flag }));
  }
  const badSplits = [undefined, "-1", "-0.25", "--help", ""];
  for (const value of badSplits) {
    test(`duration values: refuse split --${flag} ${JSON.stringify(value)}`, () =>
      assert.deepEqual(durationsFor("dmx-out", [durationToken(flag, value, false)]), { invalid: flag }));
  }
  const repeated = [
    [["abc", "0"], { invalid: flag }],
    [["0", "abc"], { invalid: flag }],
    [["0", "0.25"], { seconds: 10, wait: 20, [flag]: 0.25 }],
  ];
  for (const [values, expected] of repeated) {
    test(`duration values: repeated --${flag} ${JSON.stringify(values)}`, () =>
      assert.deepEqual(durationsFor("dmx-out", values.map((value) => durationToken(flag, value))), expected));
  }
}

test("duration values: both flags set independently", () => {
  const tokens = [durationToken("seconds", "0.25"), durationToken("wait", "0", false)];
  assert.deepEqual(durationsFor("light", tokens), { seconds: 0.25, wait: 0 });
});

test("no engine: the owner starts it with the fixture library", () =>
  assert.equal(
    noEngine("127.0.0.1:7744"),
    "No engine at 127.0.0.1:7744. Start it: npm run engine -- --fixtures fixtures/qlcplus",
  ));

// [what the wait for the first picture ended with, why the check stops]
const startCases = [
  ["ready", null],
  ["closed", "The engine is gone"],
  ["guard", "The engine sent no picture"],
];
for (const [seen, why] of startCases) {
  test(`start: ${seen}`, () => assert.equal(startStep(seen), why));
}

// [the reply to SetOutput, why the check stops]
const setCases = [
  ["Accepted", null],
  ["Closed", "The engine is gone"],
  [{ Refused: { reason: { TooManyUniverses: { most: 1 } } } }, 'The engine refused output 1: {"TooManyUniverses":{"most":1}}'],
  [{ Refused: { reason: "Opening" } }, 'The engine refused output 1: "Opening"'],
  ["Failed", 'The engine refused output 1: "Failed"'],
];
for (const [reply, why] of setCases) {
  test(`SetOutput answered ${JSON.stringify(reply)}`, () => assert.equal(setReply(reply), why));
}

const usbPro = (adapter, first) => ({ Kind: { kind: { DmxUsbPro: { adapter } }, universes: { first, count: 1 } } });
const ddp = { Kind: { kind: { Ddp: { address: "10.0.0.5:4048", color: "Rgb" } }, universes: { first: 1, count: 2 } } };

// Rows of plans/505.md, part 2, first steps: [row, output 1 of the project, plan]
const outputCases = [
  ["no output 1", null, { universe: 1, set: SET_OUTPUT }],
  ["adapter 1, universe 1", usbPro(1, 1), { universe: 1, set: null }],
  ["adapter 1, universe 2", usbPro(1, 2), { universe: 2, set: null }],
  ["adapter 2", usbPro(2, 1), { refusal: /^Output 1 is used by DMX USB Pro adapter 2\./ }],
  ["DDP", ddp, { refusal: /^Output 1 is used by DDP to 10\.0\.0\.5:4048\./ }],
  ["attached by hand", { Attached: { universes: { first: 1, count: 1 } } }, { refusal: /a device attached by hand/ }],
];
for (const [row, output, want] of outputCases) {
  test(`output 1: ${row}`, () => {
    const got = outputPlan({ outputs: [output, null] });
    if (want.refusal) assert.match(got.refusal, want.refusal);
    else assert.deepEqual(got, want);
  });
}

test("output 1 set by a check: adapter 1, universe 1, the default rate", () =>
  assert.deepEqual(SET_OUTPUT, {
    SetOutput: { output: 1, kind: { DmxUsbPro: { adapter: 1 } }, universes: { first: 1, count: 1 }, rate: null },
  }));

const counted = (accepted, dropped, failed) => ({ accepted, dropped, failed, off_beat: 0 });
// [status of output 1, its counters, step, text when the wait ends]. The adapter drops each frame until its widget
// answers label 3, and fails each frame while there is no port (crates/outputs/src/dmx_usb_pro.rs, take).
const waitCases = [
  [null, undefined, "wait", /finds no USB device 0403:6001 "DMX USB PRO"/],
  ["NotFound", counted(0, 0, 0), "wait", /finds no USB device 0403:6001 "DMX USB PRO"/],
  ["NotFound", counted(0, 0, 90), "wait", /finds no USB device 0403:6001 "DMX USB PRO"/],
  ["NotFound", counted(0, 3, 90), "wait", /a device is there, but the widget gives no answer/i],
  ["Connecting", counted(0, 0, 0), "wait", /the widget gives no answer/],
  ["Running", counted(1, 3, 0), "ok", null],
  [{ Reconnecting: { failures: 3 } }, counted(9, 0, 3), { refusal: "The adapter is lost (3 failed sends). Check the USB cable" }, null],
];
for (const [status, counters, step, ends] of waitCases) {
  test(`waiting for output 1 at ${JSON.stringify(status)}, ${JSON.stringify(counters)}`, () => {
    assert.deepEqual(waitStep(status), step);
    if (ends) assert.match(notRunning(status, counters), ends);
  });
}

// The span of `AdapterFrame` is one period of the widget: 1 s / its rate (ENTTEC DMX USB Pro API v1.44, p.3,
// rate 1 to 40, 0 = as fast as it can). [row, source, high_us, answered, text]
const frame = (source, high_us) => ({
  output: 1,
  after_handoff: [
    { stage: "HostToAdapter", span: "NotKnown" },
    { stage: "AdapterFrame", span: { Computed: { low_us: 0, high_us, source } } },
  ],
});
const widgetCases = [
  ["the default rate, 40", frame("AdapterRead", 25_000), true, "answered: it sends 40 DMX frames a second"],
  ["rate 30", frame("AdapterRead", 33_334), true, "answered: it sends 30 DMX frames a second"],
  ["rate 1", frame("AdapterRead", 1_000_000), true, "answered: it sends 1 DMX frames a second"],
  ["rate 0", frame("AdapterReadAsFastAsItCan", 22_679), true, "answered: it sends DMX frames as fast as it can"],
  ["no answer", frame("AdapterDefault", 25_000), false, "did not give its settings"],
  ["no row", undefined, false, "did not give its settings"],
];
for (const [row, health, answered, text] of widgetCases) {
  test(`widget: ${row}`, () => assert.deepEqual(widget(health), { answered, text }));
}

test("the adapter report", () =>
  assert.equal(
    adapterReport(1, "answered: it sends 40 DMX frames a second"),
    [
      "Adapter found.",
      '  USB id    0403:6001 "DMX USB PRO": the engine opens only this id',
      "  Output 1  Running, universe 1",
      "  Widget    answered: it sends 40 DMX frames a second",
    ].join("\n"),
  ));

const patched = (fixture, universe, address, channels) => ({ fixture, name: `F${fixture}`, universe, address, channels });
const held = (at, level) => Object.assign(new Array(512).fill(0), { [at - 1]: level });
// [row, picture, universe, refusal]
const emptyCases = [
  ["nothing", { patch: [], universes: [new Array(512).fill(0)] }, 1, null],
  ["no levels yet", { patch: [], universes: [] }, 1, null],
  ["a fixture in universe 1", { patch: [patched(1, 1, 37, 4)], universes: [] }, 1, /^Fixture 1 "F1" is patched in universe 1\./],
  ["a fixture in universe 2 only", { patch: [patched(1, 2, 1, 4)], universes: [] }, 1, null],
  ["a fixture of universe 1 into universe 2", { patch: [patched(1, 1, 510, 6)], universes: [] }, 2, /^Fixture 1 "F1"/],
  ["a fixture that ends at 512", { patch: [patched(1, 1, 509, 4)], universes: [] }, 2, null],
  ["a fixture that ends at 512, in universe 1", { patch: [patched(1, 1, 509, 4)], universes: [] }, 1, /^Fixture 1 "F1"/],
  ["a fixture that ends at slot 1 of universe 2", { patch: [patched(1, 1, 509, 5)], universes: [] }, 2, /^Fixture 1 "F1"/],
  ["one channel at 512", { patch: [patched(1, 1, 512, 1)], universes: [] }, 1, /^Fixture 1 "F1"/],
  ["one channel at 512, output on 2", { patch: [patched(1, 1, 512, 1)], universes: [] }, 2, null],
  ["one channel at 1 of universe 2, output on 1", { patch: [patched(1, 2, 1, 1)], universes: [] }, 1, null],
  ["a raw level", { patch: [], universes: [held(100, 200)] }, 1, /^Channel 100 of universe 1 is held at 200\./],
  ["a raw level at 0", { patch: [], universes: [held(100, 0)] }, 1, null],
  ["a raw level at 1", { patch: [], universes: [held(512, 1)] }, 1, /^Channel 512 of universe 1 is held at 1\./],
  ["a raw level in universe 1, output on 2", { patch: [], universes: [held(1, 255), new Array(512).fill(0)] }, 2, null],
];
for (const [row, picture, universe, refusal] of emptyCases) {
  test(`universe empty: ${row}`, () => {
    const got = notEmpty(picture, universe);
    if (refusal) assert.match(got, refusal);
    else assert.equal(got, null);
  });
}

const counters = (accepted, dropped, failed) => ({ accepted, dropped, failed, off_beat: 0 });
// [row, before, now, status, phase, step]. The hang guard runs only once the seconds passed.
const dmxOutCases = [
  ["counting", counters(10, 0, 0), counters(50, 0, 0), "Running", "counting", "wait"],
  ["counting, no frame yet", counters(10, 0, 0), counters(10, 0, 0), "Running", "counting", "wait"],
  ["passed, no frame yet", counters(10, 0, 0), counters(10, 0, 0), "Running", "passed", "wait"],
  ["passed", counters(10, 1, 0), counters(450, 3, 0), "Running", "passed", { code: 0, text: "440 frames accepted, 2 dropped, 0 failed" }],
  ["passed, one frame", counters(10, 0, 0), counters(11, 0, 0), "Running", "passed", { code: 0, text: "1 frames accepted, 0 dropped, 0 failed" }],
  ["passed with a failed send", counters(10, 0, 0), counters(400, 0, 2), "Running", "passed", { code: 1, text: "390 frames accepted, 0 dropped, 2 failed" }],
  ["hung, no frame", counters(10, 0, 0), counters(10, 4, 0), "Running", "hung",
    { code: 1, text: "The adapter accepted no frame. 0 frames accepted, 4 dropped, 0 failed" }],
  ["hung, then a frame", counters(10, 0, 0), counters(12, 0, 0), "Running", "hung", { code: 0, text: "2 frames accepted, 0 dropped, 0 failed" }],
  ["lost", counters(10, 0, 0), counters(30, 0, 1), { Reconnecting: { failures: 1 } }, "counting",
    { code: 1, text: "Output 1 is Reconnecting (1 failed sends) now. 20 frames accepted, 0 dropped, 1 failed" }],
  ["not found", counters(0, 0, 0), counters(0, 0, 0), "NotFound", "passed", { code: 1, text: "Output 1 is NotFound now. 0 frames accepted, 0 dropped, 0 failed" }],
  ["removed", counters(5, 0, 0), counters(5, 0, 0), null, "counting", { code: 1, text: "Output 1 is removed now. 0 frames accepted, 0 dropped, 0 failed" }],
];
for (const [row, before, now, status, phase, step] of dmxOutCases) {
  test(`dmx out: ${row}`, () => assert.deepEqual(dmxOutStep(before, now, status, phase), step));
}

// Output 1 not running, in each phase: the status and the counts, before any hang guard. [status, its name]
const stoppedCases = [
  [{ Reconnecting: { failures: 1 } }, "Reconnecting (1 failed sends)"],
  ["NotFound", "NotFound"],
  ["Connecting", "Connecting"],
  [null, "removed"],
];
for (const [status, name] of stoppedCases) {
  for (const phase of ["counting", "passed", "hung"]) {
    test(`dmx out: output 1 ${name}, ${phase}`, () =>
      assert.deepEqual(dmxOutStep(counters(10, 0, 0), counters(10, 0, 1), status, phase), {
        code: 1,
        text: `Output 1 is ${name} now. 0 frames accepted, 0 dropped, 1 failed`,
      }));
  }
}

// --- hardware:light ---

test("a check finds the fixture an earlier run left by its name", () => {
  assert.equal(leftOver([patched(3, 1, 1, 3), { ...patched(7, 1, 20, 3), name: NAME }]), 7);
  assert.equal(leftOver([patched(3, 1, 1, 3)]), null);
});

// [reply to the Unpatch of fixture 7, left by an earlier run; why the check stops]
const leftOverCases = [
  ["Accepted", null],
  ["Closed", "The engine is gone"],
  [{ Refused: { reason: "NotPatched" } }, 'The engine refused to remove fixture 7: "NotPatched"'],
];
for (const [reply, why] of leftOverCases) {
  test(`left over, Unpatch answered ${JSON.stringify(reply)}`, () => assert.equal(leftOverReply(7, reply), why));
}

const match = (maker, model) => ({ maker, model, kind: "Other", modes: [] });
// [row, matches of Search, text]
const notFoundCases = [
  ["no match", [], 'No fixture "Generic" "RGB Par" in the library.'],
  ["two matches", [match("Generic", "Generic RGB"), match("Generic", "Generic RGBW")],
    'No fixture "Generic" "RGB Par" in the library.\nBest matches:\n  --maker "Generic" --model "Generic RGB"\n  --maker "Generic" --model "Generic RGBW"'],
  ["seven matches: the best five", Array.from({ length: 7 }, (_, i) => match("M", `P${i}`)),
    ['No fixture "Generic" "RGB Par" in the library.', "Best matches:", ...[0, 1, 2, 3, 4].map((i) => `  --maker "M" --model "P${i}"`)].join("\n")],
];
for (const [row, matches, text] of notFoundCases) {
  test(`not found: ${row}`, () => assert.equal(notFound("Generic", "RGB Par", matches), text));
}

// [row, state of the picture, why the light cannot answer]
const dimmedCases = [
  ["Blackout off, Master full", { blackout: false, master: 255 }, null],
  ["Blackout on", { blackout: true, master: 255 }, /^Blackout is on/],
  ["Master 128", { blackout: false, master: 128 }, /^Master is at 128/],
  ["Master 0, Blackout on", { blackout: true, master: 0 }, /^Blackout is on/],
];
for (const [row, state, why] of dimmedCases) {
  test(`light at start: ${row}`, () => {
    const got = dimmed(state);
    if (why) assert.match(got, why);
    else assert.equal(got, null);
  });
}

// [library of the picture, step]
const libraryCases = [
  ["Reading", "wait"],
  [{ Read: { read: 1782, failed: 3 } }, "ok"],
  ["NoFolder", { refusal: "The engine has no fixture library" }],
  ["CannotOpen", { refusal: "The engine has no fixture library" }],
];
for (const [library, step] of libraryCases) {
  test(`library ${JSON.stringify(library)}`, () => assert.deepEqual(libraryStep(library), step));
}

// The functions of each mode as the engine's `Fixture` reply gives them (its roles, from the QLC+ files named).
const reply = (maker, model, modes) => ({
  maker,
  model,
  modes: Object.entries(modes).map(([name, functions]) => ({ name, channels: functions.map((f) => ({ name: "", function: f })) })),
});
const fr50z = reply("American DJ", "Encore FR50z", {
  "1-Channel": ["Dimmer"],
  "2-Channel": ["Dimmer", "Shutter"],
  "2-2-Channel": ["Dimmer", "Dimmer"],
});
const genericRgb = reply("Generic", "Generic RGB", { RGB: ["Red", "Green", "Blue"], "Dimmer RGB": ["Dimmer", "Red", "Green", "Blue"] });
const af150 = reply("Stairville", "AF-150", { "1ch": [{ Other: { name: "Intensity" } }] });
const zf1500 = reply("Stairville", "ZF-1500", { Normal: ["Shutter", { Other: { name: "IntensityDimmer" } }, "Speed", "Speed"] });
const uvCannon = reply("American DJ", "UV COB Cannon", { "1 Channel": ["Uv"] });
const rgbaw = reply("Maker", "Par", { "6ch": ["Dimmer", "Red", "Green", "Blue", "Amber", "White"] });
const mover = reply("Maker", "Spot", { "8ch": ["Pan", "Tilt", "Dimmer", "Shutter", "ColorWheel", "Gobo", "Speed", "Control"] });
const cmy = reply("Maker", "Wash", { "4ch": ["Cyan", "Magenta", "Yellow", "Dimmer"] });
// [row, reply, mode, plan]
const planCases = [
  ["dimmer only", fr50z, "1-Channel", { colour: false }],
  ["shutter closed at 0", fr50z, "2-Channel", { colour: false }],
  ["16-bit dimmer", fr50z, "2-2-Channel", { colour: false }],
  ["RGB only", genericRgb, "RGB", { colour: true }],
  ["dimmer and RGB", genericRgb, "Dimmer RGB", { colour: true }],
  ["RGBAW with a dimmer", rgbaw, "6ch", { colour: true }],
  ["CMY and a dimmer", cmy, "4ch", { colour: true }],
  ["a mover: the dimmer only", mover, "8ch", { colour: false }],
  ["fog in the Intensity group", af150, "1ch", { refusal: "Nothing to light: the mode has no intensity and no colour channel" }],
  ["fog dimmer preset", zf1500, "Normal", { refusal: "Nothing to light: the mode has no intensity and no colour channel" }],
  ["UV only: no colour the rig writes", uvCannon, "1 Channel", { refusal: "Nothing to light: the mode has no intensity and no colour channel" }],
  ["no such mode", genericRgb, "RGBW", { refusal: 'Generic Generic RGB has no mode "RGBW". Its modes: "RGB", "Dimmer RGB"' }],
];
for (const [row, fixture, mode, plan] of planCases) {
  test(`light plan: ${row}`, () => assert.deepEqual(lightPlan(fixture, mode), plan));
}

const fixtureTarget = { Fixture: { fixture: 4 } };
test("holds: intensity only", () =>
  assert.deepEqual(holds(4, { colour: false }), [{ SetIntensity: { target: fixtureTarget, intensity: 65535 } }]));
test("holds: intensity, then white", () =>
  assert.deepEqual(holds(4, { colour: true }), [
    { SetIntensity: { target: fixtureTarget, intensity: 65535 } },
    { SetColour: { target: fixtureTarget, red: 65535, green: 65535, blue: 65535 } },
  ]));

// Fixture 4 has lights 9 to 12. [row, seen, accepted now, held lights, step]
const picture = (accepted, lights) => ({
  state: { outputs: [{ status: "Running", counters: counters(accepted, 0, 0) }] },
  patch: [{ ...patched(4, 1, 1, 12), first: 9, lights: 4 }],
  lights,
});
const frameCases = [
  ["nothing held yet", null, 100, [], { seen: null, given: false }],
  ["another fixture's light", null, 100, [{ light: 8, intensity: 65535, colour: null }], { seen: null, given: false }],
  ["a light past the fixture", null, 100, [{ light: 13, intensity: 65535, colour: null }], { seen: null, given: false }],
  ["a light let go", null, 100, [{ light: 9, intensity: null, colour: null }], { seen: null, given: false }],
  ["the first light holds", null, 100, [{ light: 9, intensity: 65535, colour: null }], { seen: 100, given: false }],
  ["the last light holds a colour", null, 100, [{ light: 12, intensity: null, colour: { red: 1, green: 1, blue: 1 } }], { seen: 100, given: false }],
  ["seen, no frame since", 100, 100, [], { seen: 100, given: false }],
  ["seen, one frame since: it can be from before the holds", 100, 101, [], { seen: 100, given: false }],
  ["seen, two frames since", 100, 102, [], { seen: 100, given: true }],
];
for (const [row, seen, accepted, lights, step] of frameCases) {
  test(`frame: ${row}`, () => assert.deepEqual(frameStep(seen, picture(accepted, lights), 4), step));
}

// [row, output 1, blackout, master, why]
const brokenCases = [
  ["all well", { status: "Running" }, false, 255, null],
  ["lost", { status: { Reconnecting: { failures: 2 } } }, false, 255, "Output 1 is Reconnecting (2 failed sends) now"],
  ["removed", null, false, 255, "Output 1 is removed now"],
  ["Blackout", { status: "Running" }, true, 255, "Blackout went on: the light cannot answer"],
  ["Master", { status: "Running" }, false, 128, "Master went to 128: the light cannot answer at full"],
];
for (const [row, output, blackout, master, why] of brokenCases) {
  test(`light on: ${row}`, () => assert.equal(broken({ state: { outputs: [output], blackout, master } }), why));
}

// The machine of hardware:light (plans/505.md, part 2): every state against every event. A cell not in `rows`
// leaves the state as it is, with no effect.
const plan = { colour: true };
const at = (name, fixture = 4, code = 0) => ({ name, fixture, code, plan });
const EVENTS = {
  patched: { type: "patched", fixture: 4 },
  "patch refused": { type: "refused", to: "patch", reason: { Overlaps: { fixture: 2 } } },
  "hold Grabbed": { type: "taken", to: "hold" },
  "hold refused": { type: "refused", to: "hold", reason: "NoSuchLight" },
  "unpatch Accepted": { type: "taken", to: "unpatch" },
  "unpatch refused": { type: "refused", to: "unpatch", reason: "NotPatched" },
  given: { type: "given" },
  elapsed: { type: "elapsed" },
  guard: { type: "guard" },
  interrupt: { type: "interrupt" },
  broken: { type: "broken", why: "Blackout went on: the light cannot answer" },
  closed: { type: "closed" },
};
const unpatchIt = { send: { Unpatch: { fixture: 4 } }, as: "unpatch" };
const [setIntensity, setColour] = holds(4, plan);
// [state, event, next state, effects]
const rows = [
  [at("patching", null), "patched", at("lighting"), [{ send: setIntensity, as: "hold" }, { send: setColour, as: "hold" }, { watch: "frame" }]],
  [at("patching", null), "patch refused", at("end", null, 1), [{ say: 'The engine refused the patch: {"Overlaps":{"fixture":2}}' }]],
  [at("patching", null), "interrupt", at("stopping", null), []],
  [at("patching", null), "closed", at("end", null, 1), [{ say: "The engine is gone." }]],
  [at("stopping", null), "patched", at("unpatching", 4, 1), [unpatchIt]],
  [at("stopping", null), "patch refused", at("end", null, 1), [{ say: 'The engine refused the patch: {"Overlaps":{"fixture":2}}' }]],
  [at("stopping", null), "interrupt", at("end", null, 1),
    [{ say: 'Stopped by a second Ctrl-C. The fixture "hardware check" can stay patched: the next check removes it.' }]],
  [at("stopping", null), "closed", at("end", null, 1), [{ say: "The engine is gone." }]],
  [at("lighting"), "hold refused", at("unpatching", 4, 1), [{ say: "The engine refused the hold: NoSuchLight" }, unpatchIt]],
  [at("lighting"), "given", at("on"), [{ say: "The light is on." }, { timer: "seconds" }, { watch: "light" }]],
  [at("lighting"), "guard", at("unpatching", 4, 1), [{ say: "The adapter accepts no frame" }, unpatchIt]],
  [at("lighting"), "interrupt", at("unpatching", 4, 1), [unpatchIt]],
  [at("lighting"), "broken", at("unpatching", 4, 1), [{ say: "Blackout went on: the light cannot answer" }, unpatchIt]],
  [at("lighting"), "closed", at("end", 4, 1), [{ say: "The engine is gone. Fixture 4 can stay patched and lit" }]],
  [at("on"), "hold refused", at("unpatching", 4, 1), [{ say: "The engine refused the hold: NoSuchLight" }, unpatchIt]],
  [at("on"), "elapsed", at("unpatching"), [unpatchIt]],
  [at("on"), "interrupt", at("unpatching"), [unpatchIt]],
  [at("on"), "broken", at("unpatching", 4, 1), [{ say: "Blackout went on: the light cannot answer" }, unpatchIt]],
  [at("on"), "closed", at("end", 4, 1), [{ say: "The engine is gone. Fixture 4 can stay patched and lit" }]],
  [at("unpatching"), "unpatch Accepted", at("end"), [{ say: "The light is dark again. Did it go on, then dark?" }]],
  [at("unpatching", 4, 1), "unpatch Accepted", at("end", 4, 1), [{ say: "The light is dark again." }]],
  [at("unpatching"), "unpatch refused", at("end", 4, 1), [{ say: "Fixture 4 stays patched: NotPatched" }]],
  [at("unpatching"), "closed", at("end", 4, 1), [{ say: "The engine is gone. Fixture 4 can stay patched and lit" }]],
  [at("unpatching", 4, 1), "unpatch refused", at("end", 4, 1), [{ say: "Fixture 4 stays patched: NotPatched" }]],
  [at("unpatching", 4, 1), "closed", at("end", 4, 1), [{ say: "The engine is gone. Fixture 4 can stay patched and lit" }]],
  [at("unpatching"), "interrupt", at("end", 4, 1),
    [{ say: "Stopped by a second Ctrl-C. Fixture 4 can stay patched and lit: the next check removes it." }]],
  [at("unpatching", 4, 1), "interrupt", at("end", 4, 1),
    [{ say: "Stopped by a second Ctrl-C. Fixture 4 can stay patched and lit: the next check removes it." }]],
];

// Each answer of the engine (crates/wire/src/lib.rs, Reply) to each command of the machine: [sent as, answer, event]
const answerCases = [
  ["patch", { Patched: { fixture: 4 } }, { type: "patched", fixture: 4 }],
  ["patch", { Refused: { reason: { Overlaps: { fixture: 2 } } } }, { type: "refused", to: "patch", reason: { Overlaps: { fixture: 2 } } }],
  ["patch", "Accepted", { type: "refused", to: "patch", reason: "Accepted" }],
  ["patch", "Failed", { type: "refused", to: "patch", reason: "Failed" }],
  ["patch", "Stopping", { type: "refused", to: "patch", reason: "Stopping" }],
  ["patch", "Closed", { type: "closed" }],
  ["hold", { Grabbed: { grab: { slot: 1, generation: 1 } } }, { type: "taken", to: "hold" }],
  ["hold", "Accepted", { type: "taken", to: "hold" }],
  ["hold", { Refused: { reason: "NoSuchLight" } }, { type: "refused", to: "hold", reason: "NoSuchLight" }],
  ["hold", "Failed", { type: "refused", to: "hold", reason: "Failed" }],
  ["hold", "Stopping", { type: "refused", to: "hold", reason: "Stopping" }],
  ["hold", { Patched: { fixture: 4 } }, { type: "refused", to: "hold", reason: { Patched: { fixture: 4 } } }],
  ["hold", "Closed", { type: "closed" }],
  ["unpatch", "Accepted", { type: "taken", to: "unpatch" }],
  ["unpatch", { Refused: { reason: "NotPatched" } }, { type: "refused", to: "unpatch", reason: "NotPatched" }],
  ["unpatch", "Failed", { type: "refused", to: "unpatch", reason: "Failed" }],
  ["unpatch", "Stopping", { type: "refused", to: "unpatch", reason: "Stopping" }],
  ["unpatch", { Grabbed: { grab: { slot: 1, generation: 1 } } }, { type: "refused", to: "unpatch", reason: { Grabbed: { grab: { slot: 1, generation: 1 } } } }],
  ["unpatch", "Closed", { type: "closed" }],
];
for (const [to, answer, event] of answerCases) {
  test(`${to} answered ${JSON.stringify(answer)}`, () => assert.deepEqual(answerEvent(to, answer), event));
}
const STATES = [at("patching", null), at("stopping", null), at("lighting"), at("on"), at("unpatching"), at("unpatching", 4, 1), at("end")];
for (const state of STATES) {
  for (const [name, event] of Object.entries(EVENTS)) {
    const row = rows.find(([from, on]) => on === name && JSON.stringify(from) === JSON.stringify(state));
    const [next, effects] = row ? [row[2], row[3]] : [state, []];
    test(`light machine: ${state.name} (code ${state.code}) x ${name}`, () =>
      assert.deepEqual(lightStep(state, event), { state: next, effects }));
  }
}
test("light machine: every row is a cell of the matrix", () =>
  assert.ok(rows.every(([from]) => STATES.some((state) => JSON.stringify(state) === JSON.stringify(from)))));
