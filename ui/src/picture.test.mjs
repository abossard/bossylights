import assert from "node:assert/strict";
import { test } from "node:test";
import { decode, nativeShowPath, merge, outputLine, outputLines, receive, saveError, showTrouble } from "./picture.ts";

const state = (frame) => ({ frame, priority: "RealTime", blackout: false, blackout_hold: { latched: false, holders: 0 }, plays: [], outputs: [] });
const read = { Read: { read: 10, failed: 1 } };
const none = { outputs: [null, null] };
const ddp = { outputs: [{ Kind: { kind: { Ddp: { address: "127.0.0.1:4048", color: "Rgb" } } } }, null] };
const saved = [{ look: 2, name: "Amber", step: { values: { colour: null } } }];
const picture = { show: "Kept", looks: saved, state: state(1), project: none, library: "Reading", universes: [[0, 0, 0], [0, 0, 0]], frame: [[0, 0, 0], [0, 0, 0]] };

// [picture before, reply, picture after]
const table = [
  [undefined, "Accepted", undefined],
  [picture, "Accepted", picture],
  [picture, "Stopping", picture],
  [picture, { Refused: { reason: "QueueFull" } }, picture],
  [undefined, { Picture: picture }, picture],
  [picture, { Found: { fixtures: [] } }, picture],
  [picture, { Fixture: { maker: "Generic", model: "Generic RGB", kind: "ColorChanger", modes: [] } }, picture],
  [picture, { Failures: { failures: [] } }, picture],
  [undefined, { Changed: { state: state(2), project: none, library: read, show: "NotSaved", channels: [], frame: [] } }, undefined],
  [
    picture,
    { Changed: { state: state(2), project: ddp, library: read, show: "NotSaved", channels: [], frame: [[0, 7, 0]] } },
    { looks: saved, state: state(2), project: ddp, library: read, show: "NotSaved", universes: picture.universes, frame: [[0, 7, 0]] },
  ],
  [
    picture,
    {
      Changed: {
        state: state(3),
        project: none,
        library: "Reading",
        show: "None",
        channels: [{ universe: 2, address: 3, value: 9 }],
        frame: [[0, 0, 0], [0, 0, 9]],
      },
    },
    { looks: saved, state: state(3), project: none, library: "Reading", show: "None", universes: [[0, 0, 0], [0, 0, 9]], frame: [[0, 0, 0], [0, 0, 9]] },
  ],
];
for (const [before, reply, after] of table) {
  test(`receive ${JSON.stringify(reply)}`, () => assert.deepEqual(receive(before, reply), after));
}

// A null delta means the library of looks did not change. Removing its last look sends [].
for (const [change, expected] of [[null, saved], [[], []], [[{ ...saved[0], name: "Blue" }], [{ ...saved[0], name: "Blue" }]]]) {
  test(`saved looks after delta ${JSON.stringify(change)}`, () => {
    const next = receive(picture, { Changed: { state: state(2), project: none, library: read, show: "NotSaved", channels: [], frame: [], looks: change } });
    assert.deepEqual(next.looks, expected);
    if (change === null) assert.equal(next.looks, saved);
  });
}

// [channels, universes after]
const merges = [
  [[], [[1, 2]]],
  [[{ universe: 1, address: 2, value: 7 }], [[1, 7]]],
  [[{ universe: 2, address: 1, value: 7 }], [[1, 2]]], // no such universe here
  [[{ universe: 1, address: 3, value: 7 }], [[1, 2]]], // no such address here
];
for (const [channels, expected] of merges) {
  test(`merge ${JSON.stringify(channels)}`, () => {
    const before = [[1, 2]];
    assert.deepEqual(merge(before, channels), expected);
    assert.deepEqual(before, [[1, 2]], "the old picture stays as it was");
  });
}

// A reply as text, whether this UI can read it. serde's externally tagged JSON: a unit variant is a string,
// any other an object of exactly one key. Picture and Changed carry a state with outputs, a project and a library.
const parts = { show: "Kept", looks: [], state: state(1), project: { outputs: [] }, library: "Reading", frame: [[0, 255]] };
const chan = { universe: 1, address: 2, value: 3 };
const texts = [
  [JSON.stringify({ SaveFailed: { why: "AlreadyExists" } }), true],
  [JSON.stringify({ SaveFailed: { why: "Unexpected" } }), false],
  [JSON.stringify({ SaveFailed: null }), false],
  [JSON.stringify({ Started: { play: { slot: 1, generation: 9 } } }), true],
  [JSON.stringify({ Started: { play: { slot: 1 } } }), false],
  [JSON.stringify({ Picture: { ...parts, universes: [], looks: saved } }), true],
  [JSON.stringify({ Picture: { ...parts, universes: [], looks: [{ look: 1, name: "Incomplete", step: {} }] } }), false],
  [JSON.stringify({ Picture: { ...parts, universes: [], looks: [{ look: 1, name: "Incomplete", pattern: {} }] } }), false],
  ['"Accepted"', true],
  ['{"Refused":{"reason":"QueueFull"}}', true],
  [JSON.stringify({ Picture: { ...parts, universes: [] } }), true],
  [JSON.stringify({ Changed: { ...parts, channels: [] } }), true],
  [JSON.stringify({ Picture: { ...parts, universes: [], looks: null } }), false],
  [JSON.stringify({ Changed: { ...parts, channels: [], looks: null } }), true],
  [JSON.stringify({ Changed: { ...parts, channels: [], looks: ["Blue"] } }), false],
  [JSON.stringify({ Picture: { ...parts, universes: [], state: { ...state(1), blackout_hold: {} } } }), false],
  [JSON.stringify({ Picture: { ...parts, universes: [], state: { ...state(1), plays: [null] } } }), false],
  ["null", false],
  ["[]", false],
  ["{}", false],
  ["7", false],
  ['{"Accepted":1,"Stopping":2}', false],
  ["not json", false],
  ['{"Picture":null}', false],
  ['{"Changed":null}', false],
  [JSON.stringify({ Picture: parts }), false], // no universes
  [JSON.stringify({ Changed: { ...parts, channels: [], frame: undefined } }), false], // no frame
  [JSON.stringify({ Picture: { ...parts, universes: [], frame: [7] } }), false], // a frame of no universes
  [JSON.stringify({ Changed: { ...parts, state: {} } }), false], // a state without outputs
  [JSON.stringify({ Picture: { ...parts, universes: [[0, 255]] } }), true],
  [JSON.stringify({ Changed: { ...parts, channels: [chan] } }), true],
  [JSON.stringify({ Picture: { ...parts, project: {}, universes: [] } }), false], // a project without outputs
  [JSON.stringify({ Changed: { ...parts, channels: [null] } }), false],
  [JSON.stringify({ Changed: { ...parts, channels: [{ ...chan, value: "3" }] } }), false],
  [JSON.stringify({ Picture: { ...parts, universes: [null] } }), false],
];
for (const [text, readable] of texts) {
  test(`decode ${text}: ${readable ? "read" : "unreadable"}`, () => assert.equal(decode(text) !== undefined, readable));
}

// Hand-worked rows from the show-file state table in docs/history/process/plans/399.md.
const unopened = [
  ["CannotRead", "The engine could not read the show file."],
  [{ Broken: { line: 4, column: 17 } }, "The show file has an error at line 4, column 17."],
  [{ Taken: { fixture: 12 } }, "Fixture 12 repeats a fixture or light number."],
  [{ LookTaken: { look: 7 } }, "More than one look uses number 7."],
  [{ Refused: { reason: "NoSuchMode" } }, "The engine could not apply the settings in this show."],
  [{ Refused: { reason: { LookInUse: { look: 7 } } } }, "The engine could not apply the settings in this show."],
  [{ TooBig: { most: 67_108_864 } }, "The show file exceeds the size limit of 67,108,864 bytes."],
];
const saves = [
  ["Kept", undefined],
  ["None", "No show file chosen. Changes are unsaved."],
  ["NotSaved", "Changes are unsaved."],
  ...unopened.map(([why, message]) => [{ LeftAlone: { why } }, `${message} Changes are unsaved.`]),
];
for (const [show, trouble] of saves) {
  test(`both subscription messages carry the show file state ${JSON.stringify(show)}`, () => {
    const full = decode(JSON.stringify({ Picture: { ...picture, show } }));
    const delta = decode(JSON.stringify({ Changed: { ...parts, show, looks: null, channels: [] } }));
    assert.deepEqual(receive(undefined, full).show, show);
    assert.deepEqual(receive(picture, delta).show, show);
    assert.equal(showTrouble(show), trouble);
  });
}
const badReasons = [
  null, "", "Missing", {}, [], { CannotRead: {} }, { Other: {} },
  { Broken: null }, { Broken: { line: 3 } }, { Broken: { line: "3", column: 6 } },
  { Broken: { line: 3, column: -1 } }, { Broken: { line: 1.25, column: 6 } }, { Newer: { version: 99 } }, { Older: { version: 3 } },
  { Taken: { fixture: 65_536 } }, { LookTaken: { look: -1 } }, { TooBig: { most: Number.MAX_SAFE_INTEGER + 1 } },
  { Refused: {} }, { Refused: { reason: null } }, { Refused: { reason: "" } },
  { Refused: { reason: { LookInUse: 1 } } }, { Refused: { reason: { Foo: {}, Bar: {} } } },
  { Taken: { fixture: 1 }, LookTaken: { look: 2 } },
];
for (const show of [
  undefined, null, "Saved", {}, { LeftAlone: null }, { LeftAlone: {} },
  { LeftAlone: { why: "CannotRead" }, Kept: {} },
  ...badReasons.map((why) => ({ LeftAlone: { why } })),
]) {
  test(`refuses a picture or change with an unreadable show state ${JSON.stringify(show)}`, () => {
    assert.equal(decode(JSON.stringify({ Picture: { ...picture, show } })), undefined);
    assert.equal(decode(JSON.stringify({ Changed: { ...parts, show, looks: null, channels: [] } })), undefined);
  });
}

const saveReplies = [
  ["Accepted", undefined],
  [{ SaveFailed: { why: "ChooseFile" } }, "Choose a new show file with Save as."],
  [{ SaveFailed: { why: "InvalidPath" } }, "Enter a full path ending in .bossylights."],
  [{ SaveFailed: { why: "AlreadyExists" } }, "A file already exists there. Choose a new name."],
  [{ SaveFailed: { why: "CannotWrite" } }, "Could not write the show. Choose a writable folder or check the disk space."],
  ["Stopping", "The engine is stopping."],
  ["Failed", "Save failed. Try again."],
  [undefined, "The engine disconnected before confirming the save."],
];
for (const [reply, message] of saveReplies) {
  test(`saving feedback for ${JSON.stringify(reply)}`, () => assert.equal(saveError(reply), message));
}

// An output in plain words: where it sends, its state, and the rate while it runs. Written by hand (owner, #266).
const run = { first: 1, count: 1 };
const counters = { accepted: 9, dropped: 1, failed: 2, off_beat: 3 };
const usb = (adapter) => ({ Kind: { kind: { DmxUsbPro: { adapter } }, universes: run } });
const ddpTo = (address) => ({ Kind: { kind: { Ddp: { address, color: "Rgb" } }, universes: run } });
// [status, rate, set up as, line]
const lines = [
  ["Running", "44", usb(1), "DMX USB Pro, running, 44 a second"],
  ["Running", "30", usb(2), "DMX USB Pro 2, running, 30 a second"],
  ["NotFound", "44", usb(1), "DMX USB Pro, not found"],
  ["Connecting", "44", usb(1), "DMX USB Pro, connecting"],
  [{ Reconnecting: { failures: 4 } }, "60", ddpTo("10.0.0.5:4048"), "DDP to 10.0.0.5:4048, reconnecting"],
  ["Running", "60", ddpTo("10.0.0.5:4048"), "DDP to 10.0.0.5:4048, running, 60 a second"],
  ["Running", "30", { Attached: { universes: run } }, "a test device, running, 30 a second"],
  ["Running", "30", null, "an output, running, 30 a second"],
];
for (const [status, rate, setUp, line] of lines) {
  test(`output line: ${line}`, () => assert.equal(outputLine({ universes: run, rate, status, counters }, setUp, "now"), line));
}

// The last picture before the connection went: where it sends, and that its state is not known now.
// [status, set up as, line]
const before = [
  ["Running", usb(1), "DMX USB Pro, state not known"],
  [{ Reconnecting: { failures: 4 } }, ddpTo("10.0.0.5:4048"), "DDP to 10.0.0.5:4048, state not known"],
];
for (const [status, setUp, line] of before) {
  test(`output line seen before: ${line}`, () => assert.equal(outputLine({ universes: run, rate: "44", status, counters }, setUp, "before"), line));
}

test("output lines: one per output the engine runs, in order", () => {
  const output = (status) => ({ universes: run, rate: "44", status, counters });
  const shown = { ...picture, state: { ...picture.state, outputs: [output("Running"), null, output("NotFound")] }, project: { outputs: [usb(1), null, ddpTo("10.0.0.5:4048")] } };
  assert.deepEqual(outputLines(shown, "now"), ["DMX USB Pro, running, 44 a second", "DDP to 10.0.0.5:4048, not found"]);
});


for (const [picked, file] of [
  ["/home/operator/Friday", "/home/operator/Friday.bossylights"],
  ["/home/operator/Friday.bossylights", "/home/operator/Friday.bossylights"],
  ["/folder.with.dots/Friday", "/folder.with.dots/Friday.bossylights"],
  ["/home/operator/old.json", "/home/operator/old.json"],
  ["C:\\Shows\\Friday", "C:\\Shows\\Friday.bossylights"],
]) test(`new show picked as ${picked}`, () => assert.equal(nativeShowPath(picked), file));
