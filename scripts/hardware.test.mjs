import assert from "node:assert/strict";
import { test } from "node:test";
import {
  SET_OUTPUT,
  adapterReport,
  dmxOutStep,
  noEngine,
  notEmpty,
  notRunning,
  outputPlan,
  setReply,
  startStep,
  waitStep,
  widget,
} from "./hardware.mjs";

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
