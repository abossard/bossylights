// The presses of the comparison: what each hand does, in order. An act is one of
//   { send, window }  a command. With a list, the engine gets the first form that it knows: [new form, old form]. A function gets the picture, as the window reads it.
//   { program, old, window }  an act of the programmer. An engine that does not know the request Program gets the commands `old`, one after the other, and then the press "Applied"
//   { ask, window }   another request, for example "PlaySong"
//   { midi, gives }   the bytes of the controller, and how many frames come from them: with a list, [in the engine that knows the new form of each command so far, in an older one]
//   { os2l }          what VirtualDJ reports now
//   { found }         the desk found the song of the deck
//   { values }        the act is this number of commands in one of the engines, for example a value for 2 fixtures: it is so many frames, and only the last one counts
//   { ms }            the time goes on
//   { part, allowed } a name for the messages, and the 1 difference that the part can have (differences.mjs)
import { lowerKey, padAt, rightKey } from "../../e2e/controller.ts";

export const DDP = (address) => ({ SetOutput: { output: 1, kind: { Ddp: { address, color: "Rgbw" } }, universes: { first: 1, count: 5 }, rate: "60" } });
export const send = (send, window = 0) => ({ send, window });
export const ask = (ask, window = 0) => ({ ask, window });
const program = (program, ...old) => ({ program, old, window: 0, values: old.length });
export const ms = (ms) => ({ ms });
export const part = (part) => ({ part });
export const fixture = (number) => ({ Fixture: { fixture: number } });
const note = (n, down) => ({ midi: down ? [0x90, n, 0x7f] : [0x80, n, 0], gives: 1 });
/** A press on a key that selects something, and its end: they run no frame. */
const key = (n) => ({ midi: [...note(n, true).midi, ...note(n, false).midi], gives: 0 });
const fader = (n, ...positions) => ({ midi: positions.flatMap((at) => [0xb0, 0x30 + n - 1, at]), gives: 1 });
/** The pad of the cell in row 1 and column `look`. */
const pad = (look) => padAt(look, 1);

/** The play of `look` that runs in the picture of the old and of the new engine. */
const playOf = (picture, look) => picture.state.plays.find((play) => play.stack === look && !(typeof play.state === "object" && "FadingOut" in play.state))?.play;
export const stop = (look) => (picture) => { const play = playOf(picture, look); return play && { StopPlay: { play } }; };
export const back = (look) => (picture) => { const play = playOf(picture, look); return play && { Back: { play } }; };

export const tap = (look, window = 0) => [send({ PressButton: { stack: look } }, window), ms(80), send({ ReleaseButton: { stack: look } }, window)];
const long = (look, window = 0) => [send({ PressButton: { stack: look } }, window), ms(600), send({ ReleaseButton: { stack: look } }, window)];

/** The FX of the show. An older engine takes it in full, for each setting that a newer one takes alone. */
const fx = { PutFx: { stack: 3, cue: 1, at: 1, fx: { group: "Front", kind: { Move: { shape: "Circle", width: 60, height: 40, turn: 30, spread: 100 } }, speed: 100, size: 80 } } };
const change = (change) => ({ SetFx: { stack: 3, cue: 1, at: 1, change } });
/** A press on Blackout with Toggle, in the hand of the window `window`, that latches it or ends the latch. An older engine takes the latch that the window calculated. */
const toggle = (on, window = 0) => send([{ Blackout: { on: true, press: "Toggle" } }, { SetBlackoutLatch: { on } }], window);

/** 6 cue stacks: 1 plain with a Fade out, 2 with Cue timing and 3 cues, 3 a chase with an FX, 4 one time, 5 on Beat in the solo group of 6, 6 Flash on Low. */
const show = (address) => {
  const hold = (n, intensity, [red, green, blue], pan) => [
    send({ SetIntensity: { target: fixture(n), intensity } }),
    send({ SetColour: { target: fixture(n), red, green, blue } }),
    ...(pan === undefined ? [] : [send({ SetProperty: { target: fixture(n), value: { Position: { pan, tilt: 20000 } } } })]),
  ];
  const cues = (look, list) => list.flatMap(([n, ...values], at) => [...hold(n, ...values), send(at === 0 ? "Record" : { RecordCue: { stack: look } })]);
  return [
    part("the show"), send(DDP(address)), ms(100),
    send({ SetGroup: { name: "Front", members: [fixture(1), fixture(4), fixture(6)] } }), send({ AddGroupMaster: { group: "Front" } }),
    ...cues(1, [[1, 65535, [65535, 0, 0], 10000]]),
    ...cues(2, [[1, 40000, [0, 65535, 0], 50000], [6, 65535, [0, 0, 65535]], [4, 30000, [65535, 65535, 0]]]),
    ...cues(3, [[7, 65535, [65535, 0, 65535]], [8, 50000, [0, 65535, 65535]], [9, 65535, [20000, 65535, 0]]]),
    ...cues(4, [[4, 65535, [0, 0, 65535]], [1, 20000, [65535, 65535, 65535]]]),
    ...cues(5, [[6, 65535, [65535, 30000, 0]]]),
    ...cues(6, [[6, 30000, [0, 30000, 65535]], [1, 65535, [65535, 65535, 65535], 60000]]),
    send("ReleaseAll"), ms(200),
    send({ SetTiming: { stack: 2, timing: "Cue" } }), send({ SetTiming: { stack: 3, timing: "Chase" } }), send({ SetTiming: { stack: 4, timing: "Chase" } }),
    send({ SetChaseOrder: { stack: 4, order: "OneTime" } }), send({ SetTiming: { stack: 6, timing: "Cue" } }),
    ...[1, 2, 3].flatMap((cue) => [send({ SetFadeIn: { stack: 2, cue, seconds: 0.7 } }), send({ SetHold: { stack: 3, cue, seconds: 0.4 } }), send({ SetFadeIn: { stack: 3, cue, seconds: 0.3 } })]),
    ...[1, 2].map((cue) => send({ SetHold: { stack: 4, cue, seconds: 0.5 } })),
    ...[{ AddFx: { stack: 3, cue: 1, group: "Front" } }, change({ Turn: 30 }), change({ Size: 80 })].map((one) => send([one, fx])),
    ...[[1, 1.3], [2, 0.9], [3, 1.1], [4, 0.6], [5, 0.8], [6, 0]].map(([look, seconds]) => send({ SetFadeOut: { stack: look, seconds } })),
    send({ SetButtonStart: { stack: 5, start: "Beat" } }), send({ SetSoloGroup: { stack: 5, group: "Solo" } }), send({ SetSoloGroup: { stack: 6, group: "Solo" } }), send({ SetSoloGroup: { stack: 1, group: "Solo" } }),
    send({ SetButtonPress: { stack: 6, press: "Flash" } }), send({ SetPriorityLevel: { stack: 6, priority: "Low" } }), send({ SetPriorityLevel: { stack: 3, priority: "High" } }),
    send({ SetHeldPress: { stack: 1, held: "FadeTimes" } }),
    send({ MapControl: { input: 1, control: "Below 1", shift: false, action: "Blackout", press: "Hybrid", colour: null, ready: null, running: null } }),
    ms(300),
  ];
};

const execute = [
  part("Execute, a press and a long press"), ...tap(1), ms(500), ...tap(1), ms(400), ...tap(1), ms(900), ...tap(1), ms(1600), ...long(1), ms(700),
  part("Execute, the solo group and Start on Beat"), ...tap(1), ms(150), ...tap(5), ms(1200), ...tap(5), ms(300), ...tap(5), ...tap(5), ms(1500),
  part("Go and Back"), send({ Go: { stack: 2 } }), ms(300), send({ Go: { stack: 2 } }), ms(900), send({ Go: { stack: 2 } }), ms(200), send(back(2)), ms(1000), send(back(2), 1), ms(500), send(stop(2)), ms(300), send({ Go: { stack: 2 } }), ms(1000), send(stop(2), 1), ms(1200),
  part("a chase with an FX, and One time"), ...tap(3), ms(2500), ...tap(4), ms(2600), ...tap(3), ms(1500),
  part("the settings change while it plays"), ...tap(3), ...tap(2), ms(400), send({ SetFadeOut: { stack: 2, seconds: 2 } }), send({ MoveCue: { stack: 3, cue: 1, to: 3 } }), ms(500), send({ SetSpeed: { stack: 3, speed: "Double" } }), ms(500), send(stop(3)), ms(200), send({ MoveCue: { stack: 3, cue: 3, to: 1 } }), ms(400), send(stop(2)), ms(700), send("ReleaseAll"), ms(300),
  part("Flash"), ...tap(3), send({ PressButton: { stack: 6 } }), ms(500), send({ ReleaseButton: { stack: 6 } }), ms(300), send({ PressButton: { stack: 6 } }, 1), send({ PressButton: { stack: 6 } }), ms(100), send({ ReleaseButton: { stack: 6 } }), ms(100), send({ ReleaseButton: { stack: 6 } }, 1), ms(300),
  part("Blackout"), send({ Blackout: { on: true } }), ms(200), toggle(true), send({ Blackout: { on: false } }), ms(300), send({ Blackout: { on: true } }, 1), toggle(false, 1), ms(400), send({ Blackout: { on: false } }, 1), ms(200),
  part("the faders"), send({ SetMaster: { level: 100 } }), ms(100), send({ SetGroupMaster: { group: "Front", level: 60 } }), ms(100), send({ SetFader: { stack: 2, level: 90 } }), ms(400), send({ SetFader: { stack: 2, level: 200 } }, 1), ms(300), send({ SetFader: { stack: 2, level: 0 } }), ms(900), send({ SetMaster: { level: 255 } }), send({ SetGroupMaster: { group: "Front", level: 255 } }), ms(200),
  part("the programmer"), send({ SetIntensity: { target: fixture(1), intensity: 30000 } }), send({ SetColour: { target: { Group: { group: "Front" } }, red: 65535, green: 20000, blue: 0 } }, 1), ms(200), send({ SetProperty: { target: fixture(1), value: { Position: { pan: 32768, tilt: 60000 } } } }), send({ SetChannels: { target: fixture(1), channels: [[1, 1]], value: 9 } }), ms(200), ...tap(1), ms(300), send({ Release: { target: fixture(1), fade: 0.5 } }), ms(700), send("ReleaseChannels"), send("ReleaseAll"), ms(300),
  part("a kept cue stack"), send({ SetOtherEnd: { other_end: "Stay" } }), ...tap(3), ms(700), send(stop(3)), ms(500), ...tap(3), ms(400), ...tap(3), ms(200), ...tap(3), ms(300), send({ Go: { stack: 2 } }), ms(900), send(stop(2)), ms(200), send({ Go: { stack: 2 } }), ms(500), send(back(2)), ms(500), ...tap(4), ms(2500), ...tap(1), ms(300), ...tap(5), ms(900), send({ SetOtherEnd: { other_end: "Reveal" } }), ms(500), send("ReleaseAll"), ms(200),
];

const ATTRIBUTES = ["Intensity", "Colour", "Position"];
const select = (press) => ask({ Select: { press } });
const attribute = (attribute) => select({ Attribute: { attribute } });
const place = (layout) => ask({ ShowPlace: { layout, page: 1, programs: layout === "Programmer", turn: 0 } });
/** The word of the fader of the controller at its place `at`, from 0 to 127. */
const wordAt = (at) => Math.round((at * 255) / 127) * 257;
/** Red, Green, Pan and a gobo on the Mover and the Ball, then Intensity on the Mover alone. `at` is the place of the fader on the controller and `n` its number. */
const move = (n, fader, at, ...old) => ({ ...program({ Move: { fader, to: wordAt(at) } }, ...old), fader: [n, at] });
const both = (command) => [1, 4].map((n) => command(fixture(n)));
const colour = (red, green) => both((target) => ({ SetColour: { target, red: wordAt(red), green: wordAt(green), blue: 0 } }));
const property = (value) => both((target) => ({ SetProperty: { target, value } }));
const programmer = [
  part("the programmer, by hand"), send("ReleaseAll"), place("Programmer"), attribute("Colour"), select(fixture(1)), select(fixture(4)),
  move(1, "Red", 90, ...colour(90, 0)), ms(100), move(2, "Green", 127, ...colour(90, 127)), ms(100),
  attribute("Position"), move(1, "Pan", 64, ...property({ Position: { pan: wordAt(64), tilt: 0 } })), ms(100),
  program({ Set: { Gobo: { wheel: 1, slot: 4 } } }, ...property({ Gobo: { wheel: 1, slot: 4 } })), ms(100),
  attribute("Intensity"), select(fixture(1)), move(1, "Intensity", 127, { SetIntensity: { target: fixture(1), intensity: 65535 } }), ms(100),
];
/** The other acts of the window: a store, a palette, the channels and Release. */
const acts = [
  part("the programmer, stores and channels"),
  program({ StoreGroup: { name: "Hand" } }, { SetGroup: { name: "Hand", members: [fixture(1)] } }),
  program({ StoreColour: { name: "Lime" } }, { SetColourPalette: { name: "Lime", red: wordAt(90), green: 65535, blue: 0 } }),
  program({ StorePositions: { name: "Left" } }, { SetPositionPalette: { name: "Left", members: [fixture(1)] } }),
  program({ SetChannels: { channels: [[6, 7]], value: 99 } }, { SetChannels: { target: { Members: { members: [fixture(1)] } }, channels: [[6, 7]], value: 99 } }), ms(100),
  program({ ReleaseChannels: { channels: [[6, 7]], fade: 0.3 } }, { ReleaseFixtureChannels: { target: { Members: { members: [fixture(1)] } }, channels: [[6, 7]], fade: 0.3 } }), ms(400),
  select(fixture(5)), program({ Apply: { kind: "Colour", name: "Lime", fade: 0.2 } }, { ApplyPalette: { target: fixture(5), palette: "Lime", fade: 0.2 } }), ms(300),
  program({ Release: { fade: 0.3 } }, { Release: { target: { Members: { members: [fixture(5)] } }, fade: 0.3 } }), ms(400),
  select(fixture(5)), select(fixture(5)), program({ Release: { fade: 0 } }, { Release: { target: null, fade: 0 } }), ms(100), place("Execute"),
];

/** The release of Blackout on the controller, after a tap and after a long press with the latch on: the latch changes and the hold ends, in 1 command. In an older engine these are 2 commands. */
const blackoutUp = { ...note(lowerKey(1), false), gives: [1, 2], values: 2 };
const controller = [
  part("the controller"), send({ SetFader: { stack: 1, level: 0 } }), ms(100),
  ...[1, 2, 3, 5].flatMap((look) => [note(pad(look), true), ms(120), note(pad(look), false), ms(700)]),
  note(pad(6), true), ms(500), note(pad(6), false), ms(200),
  note(lowerKey(1), true), ms(100), blackoutUp, ms(300), note(lowerKey(1), true), ms(600), blackoutUp, ms(300),
  fader(9, 127, 90), ms(100), fader(9, 20), ms(200), fader(9, 127), ms(100),
  ...[1, 2, 3, 5].flatMap((look) => [note(pad(look), true), ms(50), note(pad(look), false), ms(400)]), ms(1500), send("ReleaseAll"), ms(300),
];

const reports = (at, playing, more = {}) => ({ os2l: { "deck 1 loaded": "on", "deck 1 get_filepath": "SONG", "deck 1 get_time elapsed absolute": at, "deck 1 play": playing, "deck 1 get_pitch_value": 100, ...more } });
const phase = (label, look, hit = false) => send({ PutPhaseStack: { cell: { Show: { label, hit } }, stack: look, alone: false } });
const song = [
  part("a song"), phase("Intro", 1), phase("Drop", 3), phase("Drop", 4, true), phase("Outro", 2), ask({ OpenSong: { song: 0 } }), ms(100), ask("PlaySong"), ms(4500),
  part("a jump in the song"), ask({ JumpSong: { at: 9800 } }), ms(2200), ask({ JumpSong: { at: 3500 } }, 1), ms(900), ...tap(2), ms(400), ask("PauseSong"), ms(300), ask({ JumpSong: { at: 13200 } }), ms(600),
  part("PERFORM"), ask({ PerformSong: { on: true } }), { ...reports(1500, "on"), os2l: { ...reports(1500, "on").os2l, "deck 1 masterdeck": "on" } }, ms(34), { found: true }, ...Array.from({ length: 8 }, (_, n) => [ms(250), reports(1750 + 250 * n, "on")]).flat(), ms(200),
  part("a jump of the deck"), reports(9500, "on"), ms(500), reports(10000, "on"), ms(800), reports(10800, "off"), ms(500), ask({ PerformSong: { on: false } }), ms(300), send("ReleaseAll"), ms(300),
];

/** The start of the bar `bar` of the song, counted from 0, as a window gave it to an older engine. */
const barIn = ({ songs: [{ grid }] }, bar) => Math.round(grid.bar_1_ms + 4 * bar * grid.period_ms);
/** New cues of the open song, each at the bar nearest to the Playhead: the newer engine finds the bar, and an older one gets it. */
const songCues = [
  part("cues of a song"), send("ReleaseAll"), ask({ OpenSong: { song: 0 } }), ms(100), ask({ JumpSong: { at: 9600 } }), ms(100),
  send([{ EditSongCues: { edit: { Add: { stacks: [[1, 2]] } } } }, (picture) => ({ EditSongCues: { edit: { Add: { stacks: [[1, 2]], at: barIn(picture, 4) } } } })]), ask("PlaySong"), ms(1500), ask("PauseSong"),
  ask({ JumpSong: { at: 1900 } }), ms(300), send({ SetChannel: { channel: { universe: 1, address: 1 }, value: 200 } }), ms(100),
  send(["RecordSongCue", (picture) => ({ RecordSongCue: { at: barIn(picture, 0) } })]), ms(300), ask({ JumpSong: { at: 500 } }), ms(200), ask("PlaySong"), ms(1200),
];

/** `count` presses that a seed selects, so that the states of the cue stacks meet in each way. */
function chance(seed, count) {
  let state = seed;
  const next = (n) => { state = (Math.imul(state, 1103515245) + 12345) >>> 0; return (state >>> 8) % n; };
  const look = () => 1 + next(6);
  const acts = [
    () => tap(look(), next(2)), () => tap(look(), next(2)), () => long(look(), next(2)),
    () => { const at = pad(look()); return [note(at, true), ms(1 + next(400)), note(at, false)]; },
    () => [send({ Go: { stack: 2 } })], () => [send({ Go: { stack: 6 } }, 1)], () => [send(back(2))], () => [send(stop(look()))], () => [send(stop(look()), 1)],
    () => [send({ SetFader: { stack: look(), level: next(256) } })], () => [send({ SetMaster: { level: 128 + next(128) } })],
    () => [send({ SetFadeOut: { stack: look(), seconds: (1 + next(15)) / 10 } })], () => [send({ SetFadeIn: { stack: look(), cue: 1, seconds: next(12) / 10 } })],
    () => [send({ MoveCue: { stack: 2 + next(3), cue: 1, to: 2 } })], () => [send({ SetButtonStart: { stack: look(), start: ["Now", "Beat", "Bar"][next(3)] } })],
    () => [send({ SetIntensity: { target: fixture(1), intensity: next(65536) } })], () => [send({ Release: { target: null, fade: next(5) / 10 } })],
    () => [send({ SetOtherEnd: { other_end: next(3) === 0 ? "Stay" : "Reveal" } })],
    () => [send({ SetSpeed: { stack: 3, speed: ["Half", "Normal", "Double"][next(3)] } })],
  ];
  return [part(`chance, seed ${seed}`), ...Array.from({ length: count }, () => [...acts[next(acts.length)](), ms(1 + next(700))]).flat()];
}

/** The same gestures on the buttons of the cue stacks and on Blackout, from the first window, from a second window or from the controller. */
export const gestures = (address, hand) => {
  const of = (act) => {
    const select = act.ask?.Select?.press;
    if (hand === "controller" && act.fader) return { ...fader(act.fader[0], 0, act.fader[1]), values: act.values };
    if (hand === "controller" && select?.Attribute) return key(rightKey(ATTRIBUTES.indexOf(select.Attribute.attribute) + 1));
    if (hand === "controller" && select?.Fixture) return key(lowerKey(select.Fixture.fixture + 1)); // the group Front is the first button
    if (hand === "second" && (act.program || act.ask)) return { ...act, window: 1 };
    const [command] = typeof act.send === "object" ? Object.entries(act.send) : [];
    if (hand === "second") return command ? { ...act, window: 1 } : act;
    if (hand !== "controller" || !["PressButton", "ReleaseButton"].includes(command?.[0])) return act;
    return note(pad(command[1].stack), command[0] === "PressButton");
  };
  const buttons = [
    part("tap and long press"), ...[1, 2, 3, 4, 6].flatMap((look) => [...tap(look), ms(900), ...tap(look), ms(1300), ...long(look), ms(800), ...tap(look), ms(300)]),
    part("Start on Beat and the solo group"), ...tap(1), ms(200), ...tap(5), ms(900), ...long(5), ms(700), ...tap(5), ...tap(1), ms(1500),
  ];
  return [...show(address), ...buttons.map(of), ...programmer.map(of)];
};

export const presses = (address, { seeds = [1, 2, 3], count = 150 } = {}) => [...show(address), ...execute, ...controller, ...programmer, ...acts, ...song, ...seeds.flatMap((seed) => chance(seed, count)), ...songCues];
