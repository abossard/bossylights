import assert from "node:assert/strict";
import { test } from "node:test";
import { decode, litChannels, nativeShowPath, merge, receive, saveError, showTrouble } from "./picture.ts";

const state = (frame) => ({ frame, priority: "RealTime", master: 255, blackout: false, blackout_hold: { latched: false, holders: 0 }, plays: [], outputs: [], clock: { bpm: 124, feed: 124, source: "Feed", from: "Number", automatic: true, beat_offset: 0, bpm_state: "Confirmed", start_on_audio: false, bpm_range: "From72To144", beat: 0, elapsed: 0 } });
const read = { Read: { read: 10, failed: 1 } };
const none = { outputs: [null, null] };
const span = { secs: 0, nanos: 1500 };
const summary = { count: 2, mean: span, median: span, p95: span, p99: span, worst: span };
const input = { devices: [], chosen: null, state: "Off", level: -60 };
const lostInput = { devices: ["Mixer"], chosen: "BlackHole 2ch", state: "Lost", level: -60 };
const link = { latency: null, work: null, refused: 0 };
// 1 FX runs, at place 1 of 8.
const ddp = { outputs: [{ Kind: { kind: { Ddp: { address: "127.0.0.1:4048", color: "Rgb" } }, universes: [1] } }, null] };
const move = { shape: "Line2", width: 60, height: 40, turn: 0, spread: 100 };
const movement = { group: "Back", kind: { Move: move }, speed: 200, size: 50 };
const script = { file: "steps.js", colours: [{ red: 100, green: 0, blue: 0 }], settings: { orientation: "Vertical" }, turn: "Quarter", mirror: { horizontal: true, vertical: false, blend: "Max" }, on_beat: { effect: "Invert", selection: "Walk", along: "Rows" }, white: "Rgbw" };
const saved = [{ stack: 2, name: "Cue stack 2", cue: { entries: [], fx: [movement, { ...movement, kind: { Colour: { red: 100, green: 0, blue: 0 } } }, { ...movement, kind: { Script: script } }], fade_in: 0, hold: 1, note: "" } }];
const programmer = { attribute: "Intensity", fixtures: [], group: null, applied: false, alike: [], groups: [], ring: [], channel: 1 };
// VirtualDJ with 1 deck. A value that VirtualDJ did not send is null.
const deck = { loaded: true, playing: false, master: true, song: { InList: { song: 0 } }, no_cues: false, title: "Jamming", artist: null, length: 406, bpm: 126, elapsed: 64000, remains: 342000, beat: 64 };
const virtualdj = { report_period: 10, port: 9996, mixer: { crossfader: 0.5, decks: [deck] } };
/** VirtualDJ with `cueStacks` as the Song link of the song of its deck. */
const linked = (cueStacks) => ({ ...virtualdj, mixer: { crossfader: 0.5, decks: [{ ...deck, link: cueStacks }] } });
const picture = { show: "Kept", cues: saved, buttons: [{ stack: 2, page: 1, cell: [1, 1], columns: 1, rows: 1, press: "Hybrid", held: "AtOnce", playback: "Button", start: "Now" }], controls: [{ page: 1, cell: [2, 1], control: { GroupMaster: { group: "Front" } } }], pages: [[8, 8, 1]], locked: false, cue_only: false, steps: { undo: null, redo: null, live: false }, lit: { find: [], highlight: [] }, recorded: null, priorities: [{ stack: 2, priority: "Normal" }], fade_outs: [{ stack: 2, seconds: 0 }], solo_groups: [{ stack: 2, group: "Front" }], chase_orders: [{ stack: 2, order: "PingPong" }], timings: [{ stack: 2, timing: "Cue" }], speeds: [{ stack: 2, speed: "Double" }], time_units: [{ stack: 2, unit: "Beats" }], phase_stacks: { show: [], song: [] }, colours: [{ stack: 2, colour: { red: 65535, green: 0, blue: 0 }, set: false }], flashes: [2], default_fade_out: 0, layouts: [], room: { size: { sides: [-2000, 2000, -1000, 3000], height: 4000 }, haze: 0, things: [], rows: [{ group: "Front", fixtures: [1] }], places: [{ fixture: 1, at: [0, 0, 0], turn: [0, 0, 0], own: false }], shapes: [], stand_ins: [] }, mappings: [], waiting: [], song_cues: [], song_phases: [], auto_dj: { on: false, rules: [], piece: null, coming: null, empty: 0 }, song_rules: [], songs: [], open_song: { song: null, playhead: 0, runs: false }, song_that_plays: { song: null, deck: null, playhead: 0, runs: false, placed: 0, not_stored: "NoSong" }, record_live: { on: false, take: null, refused: null, tail: [] }, controller: { name: null, devices: [], turn: 0, layout: "Show", page: 1, picked: null, functions: [] }, session_log: { choice: "Off", file: null, collector: null, answers: null, refused: false }, musicky: { folder: "", is_default: true, analysis: { path: "", songs: "NotFound" }, corrections: { path: "", songs: "NotFound" }, not_saved: null }, doctor: null, virtualdj, programmer, state: state(1), project: none, library: "Reading", universes: [[0, 0, 0], [0, 0, 0]], frame: [[0, 0, 0], [0, 0, 0]], no_led: [], patch: [], groups: [], group_properties: [], group_masters: [], palettes: [], position_palettes: [], types: [], lights: [], held_channels: [], record_option: "ChangedAttributes", load: { audio_hash: null, song_data: null, playhead: null, playhead_error: null, link }, adapters: 0, ddp: [], devices: [], searching: false, audio_input: input, unread: [] };
// A Changed reply with no new part of Execute.
const sameExecute = { buttons: null, controls: null, pages: null, locked: null, cue_only: null, steps: null, lit: null, priorities: null, fade_outs: null, solo_groups: null, chase_orders: null, timings: null, speeds: null, time_units: null, phase_stacks: null, colours: null, flashes: null, default_fade_out: null };
// A Changed reply with no new part of the rig and the programmer.
const sameRig = { patch: null, no_led: null, groups: null, group_masters: null, group_properties: null, palettes: null, position_palettes: null, types: null, cues: null, layouts: null, room: null, mappings: null, waiting: null, song_cues: null, song_phases: null, auto_dj: null, song_rules: null, songs: null, open_song: null, song_that_plays: null, record_live: null, controller: null, session_log: null, musicky: null, doctor: null, virtualdj: null, programmer: null, lights: [], held_channels: null, record_option: null, load: null };

/** A universe that starts with `values`. */
const levelsOf = (...values) => [...values, ...Array(512 - values.length).fill(0)];

test("a Changed reply has only the songs in which the rules select other cue stacks", () => {
  const [a, b, now] = [{ song: "a", pieces: [], empty: [] }, { song: "b", pieces: [], empty: [] }, { song: "b", pieces: [], empty: [{ start: 0, end: 4 }] }];
  const after = (song_rules, changed_song_rules) => receive({ ...picture, song_rules: [a, b] }, { Changed: { ...sameRig, ...sameExecute, channels: [], song_rules, changed_song_rules } }).song_rules;
  assert.deepEqual([after(null, []), after(null, [now]), after([now], [])], [[a, b], [a, now], [now]]);
});

// [picture before, reply, picture after]
const table = [
  [undefined, "Accepted", undefined],
  [picture, "Accepted", picture],
  [picture, "Stopping", picture],
  [picture, { Refused: { reason: "QueueFull" } }, picture],
  [undefined, { Picture: picture }, picture],
  [picture, { Found: { fixtures: [] } }, picture],
  [picture, { Fixture: { maker: "Generic", model: "Generic RGB", kind: "ColorChanger", modes: [] } }, picture],
  [undefined, { Changed: { state: state(2), project: none, library: read, show: "NotSaved", channels: [], frame: [], ...sameRig, adapters: 0, ddp: [], audio_input: input } }, undefined],
  [
    picture,
    { Changed: { state: state(2), project: ddp, library: read, show: "NotSaved", channels: [], frame: [[0, 7, 0]], ...sameRig, adapters: 2, ddp: ["127.0.0.1:4048"], audio_input: lostInput, ...sameExecute } },
    { cues: saved, waiting: [], devices: [], searching: false, musicky: picture.musicky, buttons: picture.buttons, controls: picture.controls, pages: picture.pages, locked: picture.locked, cue_only: picture.cue_only, steps: picture.steps, lit: picture.lit, recorded: picture.recorded, priorities: picture.priorities, fade_outs: picture.fade_outs, solo_groups: picture.solo_groups, chase_orders: picture.chase_orders, timings: picture.timings, speeds: picture.speeds, time_units: picture.time_units, phase_stacks: picture.phase_stacks, colours: picture.colours, flashes: picture.flashes, default_fade_out: picture.default_fade_out, layouts: picture.layouts, room: picture.room, mappings: picture.mappings, song_cues: picture.song_cues, song_phases: picture.song_phases, auto_dj: picture.auto_dj, song_rules: picture.song_rules, songs: picture.songs, open_song: picture.open_song, song_that_plays: picture.song_that_plays, record_live: picture.record_live, controller: picture.controller, session_log: picture.session_log, doctor: picture.doctor, virtualdj: picture.virtualdj, programmer: picture.programmer, state: state(2), project: ddp, library: read, show: "NotSaved", universes: picture.universes, frame: [[0, 7, 0]], no_led: [], patch: [], groups: [], group_properties: picture.group_properties, group_masters: [], palettes: [], position_palettes: [], types: [], lights: [], held_channels: [], record_option: "ChangedAttributes", load: picture.load, adapters: 2, ddp: ["127.0.0.1:4048"], audio_input: lostInput, unread: [] },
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
        ...sameRig,
        adapters: 0, visualizer_window: true,
        ddp: [], audio_input: input,
        ...sameExecute,
      },
    },
    { cues: saved, waiting: [], devices: [], searching: false, musicky: picture.musicky, buttons: picture.buttons, controls: picture.controls, pages: picture.pages, locked: picture.locked, cue_only: picture.cue_only, steps: picture.steps, lit: picture.lit, recorded: picture.recorded, priorities: picture.priorities, fade_outs: picture.fade_outs, solo_groups: picture.solo_groups, chase_orders: picture.chase_orders, timings: picture.timings, speeds: picture.speeds, time_units: picture.time_units, phase_stacks: picture.phase_stacks, colours: picture.colours, flashes: picture.flashes, default_fade_out: picture.default_fade_out, layouts: picture.layouts, room: picture.room, mappings: picture.mappings, song_cues: picture.song_cues, song_phases: picture.song_phases, auto_dj: picture.auto_dj, song_rules: picture.song_rules, songs: picture.songs, open_song: picture.open_song, song_that_plays: picture.song_that_plays, record_live: picture.record_live, controller: picture.controller, session_log: picture.session_log, doctor: picture.doctor, virtualdj: picture.virtualdj, programmer: picture.programmer, state: state(3), project: none, library: "Reading", show: "None", universes: [[0, 0, 0], levelsOf(0, 0, 9)], frame: [[0, 0, 0], [0, 0, 9]], no_led: [], patch: [], groups: [], group_properties: picture.group_properties, group_masters: [], palettes: [], position_palettes: [], types: [], lights: [], held_channels: [], record_option: "ChangedAttributes", load: picture.load, adapters: 0, ddp: [], audio_input: input, unread: [] },
  ],
  // The load of the parts comes with the other state of the desk. A bad load keeps the last one and is unread.
  [
    picture,
    { Changed: { state: state(2), project: none, library: "Reading", show: "Kept", channels: [], frame: [[0, 0, 0], [0, 0, 0]], ...sameRig, load: { audio_hash: summary, song_data: null, playhead: null, playhead_error: null, link }, adapters: 0, ddp: [], audio_input: input, ...sameExecute } },
    { ...picture, state: state(2), library: "Reading", load: { audio_hash: summary, song_data: null, playhead: null, playhead_error: null, link } },
  ],
  [picture, { Picture: { ...picture, load: { audio_hash: { ...summary, count: "slow" }, song_data: null, playhead: null, playhead_error: null, link } } }, { ...picture, unread: ["load"] }],
  // An attribute that the desk does not know: the desk keeps the last selection and the last attribute, and the part is unread.
  [picture, { Picture: { ...picture, programmer: { ...programmer, attribute: "Smoke" } } }, { ...picture, unread: ["programmer"] }],
  // A Picture whose first channel of Channels is not a number keeps the programmer of the last picture.
  [picture, { Picture: { ...picture, programmer: { ...programmer, channel: "13" } } }, { ...picture, unread: ["programmer"] }],
  // A Picture whose ring is not a list keeps the programmer of the last picture.
  [picture, { Picture: { ...picture, programmer: { ...programmer, ring: "Red" } } }, { ...picture, unread: ["programmer"] }],
  // A bad colour of a cue stack: the desk keeps the last colours, and the part is unread.
  [picture, { Picture: { ...picture, colours: [{ stack: 2, colour: { red: 65536, green: 0, blue: 0 }, set: true }] } }, { ...picture, unread: ["colours"] }],
  // A bad list of the cue stacks of the phases: the desk keeps the last one, and the part is unread.
  [picture, { Picture: { ...picture, phase_stacks: { show: 1, song: [] } } }, { ...picture, unread: ["phase_stacks"] }],
  // A bad list of the corrected phases: the desk keeps the last one, and the part is unread.
  [picture, { Picture: { ...picture, song_phases: [{ song: "77", phases: 1 }] } }, { ...picture, unread: ["song_phases"] }],
  // A bad deck, or no connection to VirtualDJ in a form that the desk cannot read: the desk keeps the last decks, and the part is unread.
  ...[{ ...virtualdj, report_period: 0 }, { ...virtualdj, mixer: { crossfader: 0.5, decks: [{ ...deck, title: 7 }] } }, ...[2, null, ["2"], [65536]].map(linked), { ...virtualdj, mixer: { crossfader: "left", decks: [] } }, { report_period: 10 }].map((bad) => [picture, { Picture: { ...picture, virtualdj: bad } }, { ...picture, unread: ["virtualdj"] }]),
  // The Song link of a deck: the numbers of its cue stacks.
  [picture, { Picture: { ...picture, virtualdj: linked([2, 65535]) } }, { ...picture, virtualdj: linked([2, 65535]) }],
  // VirtualDJ is gone: the decks go.
  [picture, { Picture: { ...picture, virtualdj: { ...virtualdj, mixer: null } } }, { ...picture, virtualdj: { ...virtualdj, mixer: null } }],
  // A bad audio input: the desk keeps the last devices and the last choice, and the part is unread.
  ...[{ ...lostInput, devices: [1] }, { ...lostInput, chosen: 1 }, { ...lostInput, state: "Gone" }].map((bad) => [picture, { Picture: { ...picture, audio_input: bad } }, { ...picture, unread: ["audio_input"] }]),
];
for (const [before, reply, after] of table) {
  test(`receive ${JSON.stringify(reply)}`, () => assert.deepEqual(receive(before, reply), after));
}

// A null delta means the library of cue stacks did not change. Removing its last cue stack sends [].
for (const [change, expected] of [[null, saved], [[], []], [[{ ...saved[0], name: "Blue" }], [{ ...saved[0], name: "Blue" }]]]) {
  test(`saved cues after delta ${JSON.stringify(change)}`, () => {
    const next = receive(picture, { Changed: { state: state(2), project: none, library: read, show: "NotSaved", channels: [], frame: [], ...sameRig, cues: change, adapters: 0, ddp: [], audio_input: input, ...sameExecute } });
    assert.deepEqual(next.cues, expected);
    if (change === null) assert.equal(next.cues, saved);
  });
}

// The plays after a change, by slot: the new and the other ones take their place, and those that ended go. No change keeps the same list.
const plays = [0, 1, 2].map((slot) => ({ play: { slot, generation: slot + 1 }, stack: slot + 1, waits: false, priority: "Normal", start: 0, level: 255, rows: [], cue: 1, next_in: null, fades: false }));
const [first, second, third] = plays, faded = { ...second, level: 9 }, fourth = { ...third, play: { slot: 3, generation: 4 }, stack: 4 };
for (const [change, expected] of [[undefined, plays], [{ changed: [faded], ended: [] }, [first, faded, third]], [{ changed: [], ended: [0, 2] }, [second]], [{ changed: [first], ended: [1] }, [first, third]], [{ changed: [fourth, faded], ended: [0] }, [faded, third, fourth]]]) {
  test(`plays after ${JSON.stringify(change?.ended)}, ${change?.changed.length}`, () => {
    const before = { ...picture, state: { ...picture.state, plays } };
    const next = receive(before, { Changed: { state: state(2), plays: change, project: none, library: read, show: "NotSaved", channels: [], frame: [], ...sameRig, adapters: 0, ddp: [], audio_input: input, ...sameExecute } });
    assert.deepEqual(next.state.plays, expected);
    if (!change) assert.equal(next.state.plays, plays);
  });
}

// [channels, universes after]. A universe that nothing used before has an empty list, or none.
const merges = [
  [[], [levelsOf(1, 2), []]],
  [[{ universe: 1, address: 2, value: 7 }], [levelsOf(1, 7), []]],
  [[{ universe: 2, address: 1, value: 7 }], [levelsOf(1, 2), levelsOf(7)]],
  [[{ universe: 4, address: 1, value: 7 }], [levelsOf(1, 2), [], [], levelsOf(7)]],
  [[{ universe: 1, address: 513, value: 7 }], [levelsOf(1, 2), []]], // no such address
];
for (const [channels, expected] of merges) {
  test(`merge ${JSON.stringify(channels)}`, () => {
    const before = [levelsOf(1, 2), []];
    assert.deepEqual(merge(before, channels), expected);
    assert.deepEqual(before, [levelsOf(1, 2), []], "the old picture stays as it was");
  });
}

// A reply as text, whether this UI can read it. serde's externally tagged JSON: a unit variant is a string,
// any other an object of exactly one key. Picture and Changed carry a state with outputs, a project and a library.
// A Picture or a Changed reply with a bad part is read: `receive` marks the part as unread (FR10.1, A 113).
const parts = { show: "Kept", cues: [], buttons: [], controls: [], pages: [[8, 8, 1]], locked: false, cue_only: false, steps: { undo: null, redo: null, live: false }, lit: { find: [], highlight: [] }, recorded: null, priorities: [], fade_outs: [], solo_groups: [], group_properties: [], chase_orders: [], timings: [], speeds: [], time_units: [], phase_stacks: { show: [], song: [] }, colours: [], flashes: [], default_fade_out: 0, layouts: [], room: picture.room, mappings: [], waiting: [], song_cues: [], song_phases: [], auto_dj: { on: false, rules: [], piece: null, coming: null, empty: 0 }, song_rules: [], songs: [], open_song: { song: null, playhead: 0, runs: false }, song_that_plays: { song: null, deck: null, playhead: 0, runs: false, placed: 0, not_stored: "NoSong" }, record_live: { on: false, take: null, refused: null, tail: [] }, controller: { name: null, devices: [], turn: 0, layout: "Show", page: 1, picked: null, functions: [] }, session_log: { choice: "Off", file: null, collector: null, answers: null, refused: false }, musicky: { folder: "", is_default: true, analysis: { path: "", songs: "NotFound" }, corrections: { path: "", songs: "NotFound" }, not_saved: null }, doctor: null, virtualdj, programmer, state: state(1), project: { outputs: [] }, library: "Reading", frame: [[0, 255]], no_led: [], patch: [], groups: [], group_properties: [], group_masters: [], palettes: [], position_palettes: [], types: [], lights: [], held_channels: [], record_option: "ChangedAttributes", load: { audio_hash: null, song_data: null, playhead: null, playhead_error: null, link }, adapters: 0, ddp: [], audio_input: input };
const chan = { universe: 1, address: 2, value: 3 };
const texts = [
  [JSON.stringify({ SaveFailed: { why: "AlreadyExists" } }), true],
  [JSON.stringify({ SaveFailed: { why: "Unexpected" } }), false],
  [JSON.stringify({ SaveFailed: null }), false],
  [JSON.stringify({ Started: { play: { slot: 1, generation: 9 } } }), true],
  [JSON.stringify({ Started: { play: { slot: 1 } } }), false],
  [JSON.stringify({ Picture: { ...parts, universes: [], cues: saved } }), true],
  [JSON.stringify({ Picture: { ...parts, universes: [], cues: [{ stack: 1, name: "Incomplete", cue: {} }] } }), true],
  [JSON.stringify({ Picture: { ...parts, universes: [], cues: [{ stack: 1, name: "Incomplete", pattern: {} }] } }), true],
  ['"Accepted"', true],
  ['{"Refused":{"reason":"QueueFull"}}', true],
  [JSON.stringify({ Picture: { ...parts, universes: [] } }), true],
  [JSON.stringify({ Changed: { ...parts, channels: [] } }), true],
  [JSON.stringify({ Picture: { ...parts, universes: [], cues: null } }), true],
  [JSON.stringify({ Changed: { ...parts, channels: [], cues: null } }), true],
  [JSON.stringify({ Changed: { ...parts, channels: [], cues: ["Blue"] } }), true], // a bad part of the rig: the cue stacks are an unread part
  [JSON.stringify({ Picture: { ...parts, universes: [], state: { ...state(1), blackout_hold: {} } } }), true],
  [JSON.stringify({ Picture: { ...parts, universes: [], state: { ...state(1), plays: [null] } } }), true],
  ["null", false],
  ["[]", false],
  ["{}", false],
  ["7", false],
  ['{"Accepted":1,"Stopping":2}', false],
  ["not json", false],
  ['{"Picture":null}', false],
  ['{"Changed":null}', false],
  [JSON.stringify({ Picture: parts }), true], // no universes
  [JSON.stringify({ Changed: { ...parts, channels: [], frame: undefined } }), true], // no frame: the frame is an unread part
  [JSON.stringify({ Picture: { ...parts, universes: [], frame: [7] } }), true], // a frame of no universes
  [JSON.stringify({ Changed: { ...parts, state: {} } }), true], // a state without outputs: the state is an unread part
  [JSON.stringify({ Picture: { ...parts, universes: [[0, 255]] } }), true],
  [JSON.stringify({ Changed: { ...parts, channels: [chan] } }), true],
  [JSON.stringify({ Picture: { ...parts, project: {}, universes: [] } }), true], // a project without outputs
  [JSON.stringify({ Changed: { ...parts, channels: [null] } }), true],
  [JSON.stringify({ Changed: { ...parts, channels: [{ ...chan, value: "3" }] } }), true],
  [JSON.stringify({ Picture: { ...parts, universes: [null] } }), true],
  // Master and the frame bytes are bytes: the Master fader and the frame view draw them (#673 Phase 3)
  [JSON.stringify({ Picture: { ...parts, universes: [], state: { ...state(1), master: "half" } } }), true],
  [JSON.stringify({ Picture: { ...parts, universes: [], state: { ...state(1), master: 256 } } }), true],
  [JSON.stringify({ Picture: { ...parts, universes: [], frame: [["bad"]] } }), true],
  [JSON.stringify({ Changed: { ...parts, channels: [], frame: [[0, 300]] } }), true],
  [JSON.stringify({ Picture: { ...parts, universes: [], state: { ...state(1), master: -1 } } }), true],
  [JSON.stringify({ Changed: { ...parts, channels: [], frame: [[0, 1.5]] } }), true],
  [JSON.stringify({ Changed: { ...parts, channels: [], frame: [[0, 255], [0, 300]] } }), true], // the second universe is bad
  [JSON.stringify({ Changed: { ...parts, channels: [], frame: [[0, 255]] } }), true],
];
for (const [text, readable] of texts) {
  test(`decode ${text}: ${readable ? "read" : "unreadable"}`, () => assert.equal(decode(text) !== undefined, readable));
}

// Hand-worked rows from the show-file state table in docs/history/process/plans/399.md.
const unopened = [
  ["CannotRead", "Show file: not readable"],
  ["OldFormat", "Show file: older version"],
  [{ Broken: { line: 4, column: 17 } }, "Show file error · Line: 4 · Column: 17"],
  [{ Taken: { fixture: 12 } }, "Fixture 12: number used 2 times"],
  [{ StackTaken: { stack: 7 } }, "Cue stack number 7: used 2 times"],
  [{ Refused: { reason: "NoSuchMode" } }, "Show settings: not applied"],
  [{ Refused: { reason: { StackInUse: { stack: 7 } } } }, "Show settings: not applied"],
];
const saves = [
  ["Kept", undefined],
  ["Saving", undefined],
  ["None", "Show file: none · Changes: not saved"],
  ["NotSaved", "Changes: not saved"],
  ...unopened.map(([why, message]) => [{ LeftAlone: { why } }, `${message} · Changes: not saved`]),
];
for (const [show, trouble] of saves) {
  test(`both subscription messages carry the show file state ${JSON.stringify(show)}`, () => {
    const full = decode(JSON.stringify({ Picture: { ...picture, show } }));
    const delta = decode(JSON.stringify({ Changed: { ...parts, show, cues: null, channels: [] } }));
    assert.deepEqual(receive(undefined, full).show, show);
    assert.deepEqual(receive(picture, delta).show, show);
    assert.equal(showTrouble(show), trouble);
  });
}
const badReasons = [
  null, "", "Missing", {}, [], { CannotRead: {} }, { Other: {} },
  { Broken: null }, { Broken: { line: 3 } }, { Broken: { line: "3", column: 6 } },
  { Broken: { line: 3, column: -1 } }, { Broken: { line: 1.25, column: 6 } }, { Newer: { version: 99 } }, { Older: { version: 3 } },
  { Taken: { fixture: 65_536 } }, { StackTaken: { stack: -1 } },
  { Refused: {} }, { Refused: { reason: null } }, { Refused: { reason: "" } },
  { Refused: { reason: { StackInUse: 1 } } }, { Refused: { reason: { Foo: {}, Bar: {} } } },
  { Taken: { fixture: 1 }, StackTaken: { stack: 2 } },
];
for (const show of [
  undefined, null, "Saved", {}, { LeftAlone: null }, { LeftAlone: {} },
  { LeftAlone: { why: "CannotRead" }, Kept: {} },
  ...badReasons.map((why) => ({ LeftAlone: { why } })),
]) {
  test(`marks the show as unread, in a first picture and in a change, with an unreadable show state ${JSON.stringify(show)}`, () => {
    const first = receive(undefined, decode(JSON.stringify({ Picture: { ...picture, show } })));
    assert.deepEqual([first.show, first.unread], [undefined, ["show"]]);
    const changed = decode(JSON.stringify({ Changed: { ...parts, show, cues: null, channels: [] } }));
    assert.deepEqual([receive(picture, changed)?.show, receive(picture, changed)?.unread], [picture.show, ["show"]]);
  });
}

const saveReplies = [
  ["Accepted", undefined],
  [{ SaveFailed: { why: "ChooseFile" } }, "Show file: none · Save as…"],
  [{ SaveFailed: { why: "InvalidPath" } }, "Path: not a .bossylights file"],
  [{ SaveFailed: { why: "AlreadyExists" } }, "Name: used by another file"],
  [{ SaveFailed: { why: "CannotWrite" } }, "Show: not saved · Check: folder, disk space"],
  ["Stopping", "Engine: stopping"],
  ["Failed", "Save: failed"],
  [undefined, "Save: not confirmed"],
];
for (const [reply, message] of saveReplies) {
  test(`saving feedback for ${JSON.stringify(reply)}`, () => assert.equal(saveError(reply), message));
}

for (const [picked, file] of [
  ["/home/operator/Friday", "/home/operator/Friday.bossylights"],
  ["/home/operator/Friday.bossylights", "/home/operator/Friday.bossylights"],
  ["/folder.with.dots/Friday", "/folder.with.dots/Friday.bossylights"],
  ["/home/operator/Set 1.5", "/home/operator/Set 1.5.bossylights"],
  ["C:\\Shows\\Friday", "C:\\Shows\\Friday.bossylights"],
]) test(`new show picked as ${picked}`, () => assert.equal(nativeShowPath(picked), file));

// Each entry is [what, frame, the channels that are not at 0].
const lit = [
  ["every channel at 0", [[0, 0], [0, 0]], []],
  ["counts from 1 in each universe", [[0, 200], [255, 0]], [{ universe: 1, address: 2, value: 200 }, { universe: 2, address: 1, value: 255 }]],
  ["no universe", [], []],
];
for (const [what, frame, channels] of lit) test(`lit channels: ${what}`, () => assert.deepEqual(litChannels(frame), channels));
