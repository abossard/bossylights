import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { findingFaults, inventoryFaults, machineFaults, rowFaults, unusedCommands } from "./controls/check.ts";
import { CONTRADICTIONS } from "./controls/findings.ts";
import { MACHINES, blackoutGesture, padGesture, pressUp, shownValue, targetStep, walk } from "./controls/machines.ts";
import { control, button, liveButton, yes, NOT_A_BUTTON } from "./controls/spec.ts";
import { off } from "./controls/situations.ts";
import { COMMANDS, NO_CONTROL_YET, masterLevel, masterPercent } from "./controls/commands.ts";
import { RATES } from "./controls/rows/inout.ts";
import { CONTROLS, NOT_CONTROLS } from "./controls/table.ts";

const keys = JSON.parse(readFileSync(new URL("./controls/inventory.json", import.meta.url), "utf8")).map((e) => e.key);

// The table as it is: each check finds nothing.
const checks = [
  ["no row has an empty cell, an empty gesture or a reason too long for a label", () => rowFaults(CONTROLS)],
  ["every element of the mockups has a row or a reason why not", () => inventoryFaults(CONTROLS, NOT_CONTROLS, keys)],
  ["the command list is the union of what the controls send", () => unusedCommands(CONTROLS)],
  ["every state of every machine is reached, every machine is used", () => machineFaults(CONTROLS)],
  ["every contradiction points at rows that exist", () => findingFaults(CONTROLS, CONTRADICTIONS)],
];
for (const [what, faults] of checks) test(`behaviour table: ${what}`, () => assert.deepEqual(faults(), []));

const row = (over) => control({ id: "x.y", name: "Y", screen: "Console", part: "P", from: ["a"], kit: "Button.action", kind: "play", does: "Does", sends: ["TapTempo"], gestures: liveButton("Does"), ...over });

// [what, rows, not controls, inventory keys, faults]
const faultCases = [
  ["a clean row", [row({})], {}, ["a"], []],
  ["an id used twice", [row({}), row({})], {}, ["a"], ["x.y: the id is used twice"]],
  ["a name that is not stable", [row({ id: "Pad 1" })], {}, ["a"], ["Pad 1: not a stable name (screen.part.control)"]],
  ["a row no mockup shows, decided on an issue", [row({ from: [], decided: "#107" })], {}, [], []],
  ["a row from nowhere", [row({ from: [] })], {}, [], ["x.y: stands for no element of the mockups, and names no issue that decided it"]],
  ["an empty cell", [row({ in: { lock: off("") } })], {}, ["a"], ['x.y: the cell "Lock on" is empty']],
  ["a reason too long to show", [row({ in: { lock: off("x".repeat(41)) } })], {}, ["a"], ['x.y: the reason in "Lock on" does not fit under a label (41 letters)']],
  ["neither a command nor a state of the screen", [row({ sends: [], kind: "view", gestures: button("Does") })], {}, ["a"], ["x.y: sends no command and names no state of the screen"]],
  ["a control that plays and keeps a state of its own", [row({ ui: "who wins" })], {}, ["a"], ["x.y: plays or sets, and keeps a state of the screen (who wins). It sends a command, the engine decides"]],
  ["a control that plays and fires on the way up", [row({ gestures: button("Does") })], {}, ["a"], ["x.y: plays, and fires on the way up"]],
  ["an editor button that fires on the way down", [row({ kind: "edit" })], {}, ["a"], ["x.y: does not play, and fires on the way down"]],
  ["a removed control is not held to the rule", [row({ gestures: button("Does"), first: { verdict: "remove", why: "w" } })], {}, ["a"], []],
  ["a removed control needs no command", [row({ sends: [], first: { verdict: "remove", why: "w" } })], {}, ["a"], []],
  ["what is played as a step of Undo", [row({ undo: yes("w") })], {}, ["a"], ["x.y: plays, and is a step of Undo"]],
  ["an element nobody stands for", [row({})], {}, ["a", "b"], ["b: an element of the mockups with no row and no reason"]],
  ["an element that is gone from the mockups", [row({})], { c: { is: "kit", why: "w" } }, ["a"], ["c: named in the table, not in the inventory"]],
  ["a row and not a control at once", [row({})], { a: { is: "kit", why: "w" } }, ["a"], ["a: a row (x.y) and \"not a control\" at once"]],
];
for (const [what, rows, not, inventory, expected] of faultCases) {
  test(`faults: ${what}`, () => assert.deepEqual([...rowFaults(rows), ...inventoryFaults(rows, not, inventory)], expected));
}

// [what, row, the cell with the window closed]
const closedCases = [
  ["a control of a screen is not there", row({}), { is: "gone", says: "The window is closed" }],
  ["a row cannot say otherwise", row({ in: { "window-closed": off("x") } }), { is: "gone", says: "The window is closed" }],
  ["a row of the menu bar says its own", row({ screen: "Menu bar", in: { "window-closed": off("x") } }), { is: "off", says: "x" }],
];
for (const [what, built, expected] of closedCases) {
  test(`window closed: ${what}`, () => assert.deepEqual(built.cells["window-closed"], expected));
}

test("a row that cannot be learned says so in its Learn cell", () => {
  const cell = row({ learn: NOT_A_BUTTON }).cells.learn;
  assert.deepEqual(cell, { is: "works", says: "Not picked: text cannot come from a pad or a fader. It works as usual and Learn keeps waiting" });
});

// [machine, events, the state it ends in, commands sent]
const walks = [
  ["pad", ["down", "upShort"], "on", ["StartLook"]],
  ["pad", ["down", "upLong"], "off", ["StartLook", "EndFlash"]],
  ["pad", ["down", "upShort", "down", "upShort"], "off", ["StartLook", "StopLook"]],
  ["pad", ["down", "upShort", "down", "upLong"], "off", ["StartLook", "StopLook"]],
  ["pad", ["down", "upShort", "down", "upShort", "release"], "off", ["StartLook", "StopLook"]],
  ["pad", ["down", "upShort", "down", "upShort", "down", "upLong"], "off", ["StartLook", "StopLook", "StartLook", "EndFlash"]],
  ["pad", ["down", "release", "upLong"], "off", ["StartLook"]],
  ["playPad", ["down", "upShort", "down", "upShort"], "off", ["StartLook", "EndFlash"]],
  ["tempo", ["tap"], "oneTap", ["TapTempo"]],
  ["tempo", ["tap", "lapse"], "feed", ["TapTempo"]],
  ["tempo", ["tap", "tap", "lapse"], "tap", ["TapTempo", "TapTempo"]],
  ["tempo", ["tap", "tap", "back"], "feed", ["TapTempo", "TapTempo", "ReleaseTempo"]],
  ["tempo", ["tap", "tap", "feedPicked"], "feed", ["TapTempo", "TapTempo"]],
  ["tempo", ["back"], "feed", []],
  ["indicator", ["liveOn"], "on", []],
  ["indicator", ["press", "liveOn"], "offLive", []],
  ["indicator", ["liveOn", "press", "press"], "on", []],
  ["indicator", ["liveOn", "press", "liveOff", "press"], "ready", []],
  ["learn", ["press", "pick", "moved"], "off", ["StartLearn"]],
  ["learn", ["press", "pick", "cancel"], "off", ["StartLearn", "CancelLearn"]],
  ["learn", ["press", "cancel"], "off", []],
  ["learn", ["press", "press"], "off", []],
  ["learn", ["hold", "moved"], "off", ["StartLearn"]],
  ["learn", ["press", "hold", "press"], "off", ["StartLearn", "CancelLearn"]],
  ["learn", ["press", "lockOn"], "off", []],
  ["learn", ["press", "pick", "lockOn"], "off", ["StartLearn", "CancelLearn"]],
  ["surface", ["edit", "lockOn"], "locked", []],
  ["surface", ["lockOn", "edit"], "locked", []],
  ["surface", ["lockOn", "lockOff", "edit", "done"], "playing", []],
  ["addLights", ["pick", "next", "next", "yes"], "find", ["Identify", "AddFixture", "Identify"]],
  ["addLights", ["pick", "next", "next", "no", "next"], "flash", ["Identify", "Identify", "Identify"]],
  ["addLights", ["pick", "next", "startOver"], "find", []],
  ["drag", ["down", "up"], "idle", []],
  ["drag", ["down", "move", "move", "up"], "idle", []],
  ["drag", ["down", "move", "cancel"], "idle", []],
];
for (const [name, events, end, sent] of walks) {
  test(`${name}: ${events.join(", ")}`, () => {
    const result = walk(MACHINES[name], events);
    assert.equal(result.states.at(-1), end);
    assert.deepEqual(result.sent, sent);
  });
}

// Inputs span both values the snapshot can report when a finger lands.
const blackoutEvents = [
  ["down", false], ["down", true], ["upShort", false], ["upLong", true],
  ["cancel", false], ["spaceDown", false], ["spaceUp", true],
];
const hold = { Blackout: { on: true } };
const releaseHold = { Blackout: { on: false } };
const latch = { SetBlackoutLatch: { on: true } };
const unlatch = { SetBlackoutLatch: { on: false } };
const blackoutRows = [
  ["idle", ["pointer", hold], ["unlatching", hold], ["idle"], ["idle"], ["idle"], ["space", hold], ["idle"]],
  ["space", ["both"], ["bothUnlatching"], ["space"], ["space"], ["space"], ["space"], ["idle", releaseHold]],
  ["pointer", ["pointer"], ["pointer"], ["idle", latch, releaseHold], ["idle", releaseHold], ["idle", releaseHold], ["both"], ["pointer"]],
  ["unlatching", ["unlatching"], ["unlatching"], ["idle", unlatch, releaseHold], ["idle", unlatch, releaseHold], ["idle", releaseHold], ["bothUnlatching"], ["unlatching"]],
  ["both", ["both"], ["both"], ["space", latch], ["space"], ["space"], ["both"], ["pointer"]],
  ["bothUnlatching", ["bothUnlatching"], ["bothUnlatching"], ["space", unlatch], ["space", unlatch], ["space"], ["bothUnlatching"], ["unlatching"]],
];
for (const [from, ...cells] of blackoutRows) {
  for (const [index, [event, wasLatched]] of blackoutEvents.entries()) {
    const [state, ...commands] = cells[index];
    test(`Blackout from ${from}, ${event}, latch ${wasLatched}`, () => {
      assert.deepEqual(blackoutGesture(from, event, wasLatched), { state, commands });
    });
  }
}

// Each state of the catalog pad and the editor's preview, including release by another control.
const padTableEvents = ["down", "upShort", "upLong", "cancel", "release"];
const padTableCases = [
  ["pad", "off", ["flash", "StartLook"], ["off"], ["off"], ["off"], ["off"]],
  ["pad", "flash", ["flash"], ["on"], ["off", "EndFlash"], ["off", "EndFlash"], ["off"]],
  ["pad", "on", ["onDown"], ["on"], ["on"], ["on"], ["off"]],
  ["pad", "onDown", ["onDown"], ["off", "StopLook"], ["off", "StopLook"], ["on"], ["off"]],
  ["playPad", "off", ["flash", "StartLook"], ["off"], ["off"], ["off"], ["off"]],
  ["playPad", "flash", ["flash"], ["on"], ["off", "EndFlash"], ["off", "EndFlash"], ["off"]],
  ["playPad", "on", ["onDown"], ["on"], ["on"], ["on"], ["off"]],
  ["playPad", "onDown", ["onDown"], ["off", "EndFlash"], ["off", "EndFlash"], ["on"], ["off"]],
];
for (const [machine, from, ...cells] of padTableCases) {
  for (const [index, event] of padTableEvents.entries()) {
    const [state, ...commands] = cells[index];
    test(`${machine} from ${from} on ${event}`, () => {
      const next = MACHINES[machine].table[from][event];
      assert.deepEqual([next.to, ...(next.sends ?? [])], [state, ...commands]);
    });
  }
}

// #435 the fader: every cell of its table
const faderEvents = ["down", "move", "up", "cancel", "wheelFocused", "wheelElsewhere", "key"];
const faderRows = [
  ["idle", "dragging", "idle", "idle", "idle", "idle", "idle", "idle"],
  ["dragging", "dragging", "dragging", "idle", "idle", "dragging", "dragging", "dragging"],
];
for (const [from, ...cells] of faderRows) {
  for (const [index, event] of faderEvents.entries()) {
    test(`fader from ${from} on ${event}`, () => assert.equal(MACHINES.fader.table[from][event].to, cells[index]));
  }
}

const padEvents = [["down", false], ["down", true], ["upShort", false], ["upLong", true], ["cancel", true]];
const padRows = [
  ["idle", ["starting", "StartLook"], ["stopping"], ["idle"], ["idle"], ["idle"]],
  ["starting", ["starting"], ["starting"], ["idle"], ["idle", "EndFlash"], ["idle", "EndFlash"]],
  ["stopping", ["stopping"], ["stopping"], ["idle", "StopLook"], ["idle", "StopLook"], ["idle"]],
];
for (const [from, ...cells] of padRows) {
  for (const [index, [event, running]] of padEvents.entries()) {
    const [state, command] = cells[index];
    test(`Pad from ${from}, ${event}, running ${running}`, () => {
      assert.deepEqual(padGesture(from, event, running), { state, command });
    });
  }
}
for (const [ms, event] of [[0, "upShort"], [349, "upShort"], [350, "upLong"], [500, "upLong"]]) {
  test(`pointer up after ${ms} ms`, () => assert.equal(pressUp(ms), event));
}

// The names the engine takes, read from the generated engine-api.ts (from Rust): the variants of Command and Request.
const api = readFileSync(new URL("./engine-api.ts", import.meta.url), "utf8");
const variants = (type) => {
  const text = api.split(`export type ${type} = `)[1]?.split("\nexport type ")[0] ?? "";
  return [...text.matchAll(/(?:\| |^)(?:\{ )?"(\w+)"/g)].map((m) => m[1]);
};
const live = new Set([...variants("Command"), ...variants("Request")]);
const linked = new Set(Object.values(COMMANDS).flatMap((spec) => spec.engine ?? []));
const listed = Object.keys(NO_CONTROL_YET);
// [rule, the names that break it] (#396): each engine name is carried by a catalog command, or waits with its reason.
for (const [rule, broken] of [
  ["every catalog link names an engine command or request", [...linked].filter((name) => !live.has(name))],
  ["every name without a control is an engine name", listed.filter((name) => !live.has(name))],
  ["every engine name is linked or waits for a control", [...live].filter((name) => !linked.has(name) && !listed.includes(name))],
  ["no engine name is linked and waits for a control", listed.filter((name) => linked.has(name))],
  ["every name without a control says why", listed.filter((name) => !NO_CONTROL_YET[name].trim())],
]) {
  test(`catalog and engine commands: ${rule}`, () => assert.deepEqual(broken, []));
}

// Identify only (`docs/design/theory.md`): no control drives every channel of an output.
test("no control tests a whole output", () => {
  assert.ok(!("TestOutput" in COMMANDS));
  assert.deepEqual(CONTROLS.filter((c) => c.sends.includes("TestOutput")).map((c) => c.id), []);
});

// [kind, rates]: docs/engine.md (SetOutput: 30, 44, 60) and the DMX USB Pro's most of 44 (#261).
const rates = [
  ["DDP", ["30", "44", "60"]],
  ["DMX USB Pro", ["30", "44"]],
];
for (const [kind, expected] of rates) test(`a ${kind} output offers the rates ${expected}`, () => assert.deepEqual(RATES[kind], expected));
// [rate picker, the rates it offers]: the same sources, per kind.
const pickers = [
  ["inout.out.rate", ["30", "44", "60"]],
  ["inout.out.rate-usb", ["30", "44"]],
];
for (const [id, expected] of pickers) {
  test(`the rate picker ${id} offers ${expected}`, () => assert.deepEqual(CONTROLS.find((c) => c.id === id)?.states, expected));
}

// Master is in percent on the screen and a byte on the wire. Each direction has one rounding (nfr.json N3: 50% = 128).
// Each entry is [percent, the byte that SetMaster sends, the percent that this byte shows].
const masters = [
  [0, 0, 0],
  [1, 3, 1],
  [50, 128, 50],
  [70, 179, 70],
  [99, 252, 99],
  [100, 255, 100],
];
for (const [percent, level, shown] of masters) {
  test(`Master ${percent}% sends ${level} and shows ${shown}%`, () => {
    assert.equal(masterLevel(percent), level);
    assert.equal(masterPercent(level), shown);
  });
}

// A control shows the value it sent until the first picture after the accepted reply of its last command (DP5.1).
// Each event is { send }, { reply: n, accepted, frame } or { picture: frame, reported }. Each entry is [case, events, what the control shows after each picture].
const targets = [
  ["one step: the picture after the reply shows it", [{ send: 99 }, { reply: 1, accepted: true, frame: 10 }, { picture: 11, reported: 99 }], [99]],
  ["a picture of the reply's frame keeps the target", [{ send: 90 }, { reply: 1, accepted: true, frame: 5 }, { picture: 5, reported: 100 }], [90]],
  ["a refused step shows the engine value", [{ send: 50 }, { reply: 1, accepted: false, frame: 5 }, { picture: 5, reported: 100 }], [100]],
  ["a picture of an earlier step keeps the last target (verifier 08)", [{ send: 99 }, { reply: 1, accepted: true, frame: 10 }, { picture: 11, reported: 99 }, { send: 98 }, { reply: 2, accepted: true, frame: 11 }, { send: 97 }, { picture: 12, reported: 98 }, { reply: 3, accepted: true, frame: 12 }, { picture: 13, reported: 97 }], [99, 97, 97]],
  ["the reply of an earlier step does not end the last target", [{ send: 90 }, { send: 80 }, { reply: 1, accepted: true, frame: 5 }, { picture: 6, reported: 90 }], [80]],
  ["after the target, another hand's value shows", [{ send: 90 }, { reply: 1, accepted: true, frame: 5 }, { picture: 6, reported: 90 }, { picture: 7, reported: 40 }], [90, 40]],
];
for (const [name, events, expected] of targets) {
  test(`the target of a control: ${name}`, () => {
    let target = { sent: 0 };
    const shown = [];
    for (const event of events) {
      target = targetStep(target, "picture" in event ? { picture: event.picture } : event);
      if ("picture" in event) shown.push(shownValue(target, event.reported));
    }
    assert.deepEqual(shown, expected);
  });
}
