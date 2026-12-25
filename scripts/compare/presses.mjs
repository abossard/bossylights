// The presses of the comparison: what each hand does, in order. An act is one of
//   { send, window }  a command. With a list, the engine gets the first form that it knows: [new form, old form]. A function gets the picture, as the window reads it.
//   { ask, window }   another request, for example "PlaySong"
//   { midi, gives }   the bytes of the controller, and how many frames come from them
//   { os2l }          what VirtualDJ reports now
//   { found }         the desk found the song of the deck
//   { ms }            the time goes on
//   { part }          a name for the messages
import { lowerKey, padAt } from "../../e2e/controller.ts";

const DDP = (address) => ({ SetOutput: { output: 1, kind: { Ddp: { address, color: "Rgbw" } }, universes: { first: 1, count: 5 }, rate: "60" } });
const send = (send, window = 0) => ({ send, window });
const ask = (ask, window = 0) => ({ ask, window });
const ms = (ms) => ({ ms });
const part = (part) => ({ part });
const fixture = (number) => ({ Fixture: { fixture: number } });
const note = (n, down) => ({ midi: down ? [0x90, n, 0x7f] : [0x80, n, 0], gives: 1 });
const fader = (n, ...positions) => ({ midi: positions.flatMap((at) => [0xb0, 0x30 + n - 1, at]), gives: 1 });
/** The pad of the cell in row 1 and column `look`. */
const pad = (look) => padAt(look, 1);

/** The play of `look` that runs in the picture of the old and of the new engine. */
const playOf = (picture, look) => picture.state.plays.find((play) => play.look === look && !(typeof play.state === "object" && "FadingOut" in play.state))?.play;
const stop = (look) => (picture) => { const play = playOf(picture, look); return play && { StopLook: { play } }; };
const back = (look) => (picture) => { const play = playOf(picture, look); return play && { Back: { play } }; };

const tap = (look, window = 0) => [send({ PressButton: { look } }, window), ms(80), send({ ReleaseButton: { look } }, window)];
const long = (look, window = 0) => [send({ PressButton: { look } }, window), ms(600), send({ ReleaseButton: { look } }, window)];

/** 6 cue stacks: 1 plain with a Fade out, 2 with Cue timing and 3 cues, 3 a chase with an FX, 4 one time, 5 on Beat in the solo group of 6, 6 Flash on Low. */
const show = (address) => {
  const hold = (n, intensity, [red, green, blue], pan) => [
    send({ SetIntensity: { target: fixture(n), intensity } }),
    send({ SetColour: { target: fixture(n), red, green, blue } }),
    ...(pan === undefined ? [] : [send({ SetProperty: { target: fixture(n), value: { Position: { pan, tilt: 20000 } } } })]),
  ];
  const cues = (look, list) => list.flatMap(([n, ...values], at) => [...hold(n, ...values), send(at === 0 ? "Record" : { RecordCue: { look } })]);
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
    send({ SetTiming: { look: 2, timing: "Cue" } }), send({ SetTiming: { look: 3, timing: "Chase" } }), send({ SetTiming: { look: 4, timing: "Chase" } }),
    send({ SetChaseOrder: { look: 4, order: "OneTime" } }), send({ SetTiming: { look: 6, timing: "Cue" } }),
    ...[1, 2, 3].flatMap((cue) => [send({ SetFadeIn: { look: 2, cue, seconds: 0.7 } }), send({ SetHold: { look: 3, cue, seconds: 0.4 } }), send({ SetFadeIn: { look: 3, cue, seconds: 0.3 } })]),
    ...[1, 2].map((cue) => send({ SetHold: { look: 4, cue, seconds: 0.5 } })),
    send({ PutFx: { look: 3, cue: 1, at: 1, fx: { group: "Front", kind: { Move: { shape: "Circle", width: 60, height: 40, turn: 30, spread: 100 } }, speed: 100, size: 80 } } }),
    ...[[1, 1.3], [2, 0.9], [3, 1.1], [4, 0.6], [5, 0.8], [6, 0]].map(([look, seconds]) => send({ SetFadeOut: { look, seconds } })),
    send({ SetButtonStart: { look: 5, start: "Beat" } }), send({ SetSoloGroup: { look: 5, group: "Solo" } }), send({ SetSoloGroup: { look: 6, group: "Solo" } }), send({ SetSoloGroup: { look: 1, group: "Solo" } }),
    send({ SetButtonPress: { look: 6, press: "Flash" } }), send({ SetPriorityLevel: { look: 6, priority: "Low" } }), send({ SetPriorityLevel: { look: 3, priority: "High" } }),
    send({ SetHeldPress: { look: 1, held: "FadeTimes" } }),
    send({ MapControl: { profile: "APC mini mk2", control: "Below 1", shift: false, action: "Blackout", press: "Hybrid", colour: null, ready: null, running: null } }),
    ms(300),
  ];
};

const execute = [
  part("Execute, a press and a long press"), ...tap(1), ms(500), ...tap(1), ms(400), ...tap(1), ms(900), ...tap(1), ms(1600), ...long(1), ms(700),
  part("Execute, the solo group and Start on Beat"), ...tap(1), ms(150), ...tap(5), ms(1200), ...tap(5), ms(300), ...tap(5), ...tap(5), ms(1500),
  part("Go and Back"), send({ Go: { look: 2 } }), ms(300), send({ Go: { look: 2 } }), ms(900), send({ Go: { look: 2 } }), ms(200), send(back(2)), ms(1000), send(back(2), 1), ms(500), send(stop(2)), ms(300), send({ Go: { look: 2 } }), ms(1000), send(stop(2), 1), ms(1200),
  part("a chase with an FX, and One time"), ...tap(3), ms(2500), ...tap(4), ms(2600), ...tap(3), ms(1500),
  part("the settings change while it plays"), ...tap(3), ...tap(2), ms(400), send({ SetFadeOut: { look: 2, seconds: 2 } }), send({ MoveCue: { look: 3, cue: 1, to: 3 } }), ms(500), send({ SetSpeed: { look: 3, speed: "Double" } }), ms(500), send(stop(3)), ms(200), send({ MoveCue: { look: 3, cue: 3, to: 1 } }), ms(400), send(stop(2)), ms(700), send("ReleaseAll"), ms(300),
  part("Flash"), ...tap(3), send({ PressButton: { look: 6 } }), ms(500), send({ ReleaseButton: { look: 6 } }), ms(300), send({ PressButton: { look: 6 } }, 1), send({ PressButton: { look: 6 } }), ms(100), send({ ReleaseButton: { look: 6 } }), ms(100), send({ ReleaseButton: { look: 6 } }, 1), ms(300),
  part("Blackout"), send({ Blackout: { on: true } }), ms(200), send({ SetBlackoutLatch: { on: true } }), send({ Blackout: { on: false } }), ms(300), send({ Blackout: { on: true } }, 1), send({ SetBlackoutLatch: { on: false } }, 1), ms(400), send({ Blackout: { on: false } }, 1), ms(200),
  part("the faders"), send({ SetMaster: { level: 100 } }), ms(100), send({ SetGroupMaster: { group: "Front", level: 60 } }), ms(100), send({ SetFader: { look: 2, level: 90 } }), ms(400), send({ SetFader: { look: 2, level: 200 } }, 1), ms(300), send({ SetFader: { look: 2, level: 0 } }), ms(900), send({ SetMaster: { level: 255 } }), send({ SetGroupMaster: { group: "Front", level: 255 } }), ms(200),
  part("the programmer"), send({ SetIntensity: { target: fixture(1), intensity: 30000 } }), send({ SetColour: { target: { Group: { group: "Front" } }, red: 65535, green: 20000, blue: 0 } }, 1), ms(200), send({ SetProperty: { target: fixture(1), value: { Position: { pan: 32768, tilt: 60000 } } } }), send({ SetChannels: { target: fixture(1), channels: [[1, 1]], value: 9 } }), ms(200), ...tap(1), ms(300), send({ Release: { target: fixture(1), fade: 0.5 } }), ms(700), send("ReleaseChannels"), send("ReleaseAll"), ms(300),
  part("a kept cue stack"), send({ SetOtherEnd: { other_end: "Stay" } }), ...tap(3), ms(700), send(stop(3)), ms(500), ...tap(3), ms(400), ...tap(3), ms(200), ...tap(3), ms(300), send({ Go: { look: 2 } }), ms(900), send(stop(2)), ms(200), send({ Go: { look: 2 } }), ms(500), send(back(2)), ms(500), ...tap(4), ms(2500), ...tap(1), ms(300), ...tap(5), ms(900), send({ SetOtherEnd: { other_end: "Reveal" } }), ms(500), send("ReleaseAll"), ms(200),
];

const controller = [
  part("the controller"), send({ SetFader: { look: 1, level: 0 } }), ms(100),
  ...[1, 2, 3, 5].flatMap((look) => [note(pad(look), true), ms(120), note(pad(look), false), ms(700)]),
  note(pad(6), true), ms(500), note(pad(6), false), ms(200),
  note(lowerKey(1), true), ms(100), { ...note(lowerKey(1), false), gives: 2 }, ms(300), note(lowerKey(1), true), ms(600), { ...note(lowerKey(1), false), gives: 2 }, ms(300),
  fader(9, 127, 90), ms(100), fader(9, 20), ms(200), fader(9, 127), ms(100),
  ...[1, 2, 3, 5].flatMap((look) => [note(pad(look), true), ms(50), note(pad(look), false), ms(400)]), ms(1500), send("ReleaseAll"), ms(300),
];

const reports = (at, playing, more = {}) => ({ os2l: { "deck 1 loaded": "on", "deck 1 get_filepath": "SONG", "deck 1 get_time elapsed absolute": at, "deck 1 play": playing, "deck 1 get_pitch_value": 100, ...more } });
const phase = (label, look, hit = false) => send({ PutPhaseStack: { cell: { Show: { label, hit } }, look, alone: false } });
const song = [
  part("a song"), phase("Intro", 1), phase("Drop", 3), phase("Drop", 4, true), phase("Outro", 2), ask({ OpenSong: { song: 0 } }), ms(100), ask("PlaySong"), ms(4500),
  part("a jump in the song"), ask({ JumpSong: { at: 9800 } }), ms(2200), ask({ JumpSong: { at: 3500 } }, 1), ms(900), ...tap(2), ms(400), ask("PauseSong"), ms(300), ask({ JumpSong: { at: 13200 } }), ms(600),
  part("PERFORM"), ask({ PerformSong: { on: true } }), { ...reports(1500, "on"), os2l: { ...reports(1500, "on").os2l, "deck 1 masterdeck": "on" } }, ms(34), { found: true }, ...Array.from({ length: 8 }, (_, n) => [ms(250), reports(1750 + 250 * n, "on")]).flat(), ms(200),
  part("a jump of the deck"), reports(9500, "on"), ms(500), reports(10000, "on"), ms(800), reports(10800, "off"), ms(500), ask({ PerformSong: { on: false } }), ms(300), send("ReleaseAll"), ms(300),
];

/** `count` presses that a seed selects, so that the states of the cue stacks meet in each way. */
function chance(seed, count) {
  let state = seed;
  const next = (n) => { state = (Math.imul(state, 1103515245) + 12345) >>> 0; return (state >>> 8) % n; };
  const look = () => 1 + next(6);
  const acts = [
    () => tap(look(), next(2)), () => tap(look(), next(2)), () => long(look(), next(2)),
    () => { const at = pad(look()); return [note(at, true), ms(1 + next(400)), note(at, false)]; },
    () => [send({ Go: { look: 2 } })], () => [send({ Go: { look: 6 } }, 1)], () => [send(back(2))], () => [send(stop(look()))], () => [send(stop(look()), 1)],
    () => [send({ SetFader: { look: look(), level: next(256) } })], () => [send({ SetMaster: { level: 128 + next(128) } })],
    () => [send({ SetFadeOut: { look: look(), seconds: (1 + next(15)) / 10 } })], () => [send({ SetFadeIn: { look: look(), cue: 1, seconds: next(12) / 10 } })],
    () => [send({ MoveCue: { look: 2 + next(3), cue: 1, to: 2 } })], () => [send({ SetButtonStart: { look: look(), start: ["Now", "Beat", "Bar"][next(3)] } })],
    () => [send({ SetIntensity: { target: fixture(1), intensity: next(65536) } })], () => [send({ Release: { target: null, fade: next(5) / 10 } })],
    () => [send({ SetOtherEnd: { other_end: next(3) === 0 ? "Stay" : "Reveal" } })],
    () => [send({ SetSpeed: { look: 3, speed: ["Half", "Normal", "Double"][next(3)] } })],
  ];
  return [part(`chance, seed ${seed}`), ...Array.from({ length: count }, () => [...acts[next(acts.length)](), ms(1 + next(700))]).flat()];
}

/** The same gestures on the buttons of the cue stacks and on Blackout, from the first window, from a second window or from the controller. */
export const gestures = (address, hand) => {
  const of = (act) => {
    const [command] = typeof act.send === "object" ? Object.entries(act.send) : [];
    if (hand === "second") return command ? { ...act, window: 1 } : act;
    if (hand !== "controller" || !["PressButton", "ReleaseButton"].includes(command?.[0])) return act;
    return note(pad(command[1].look), command[0] === "PressButton");
  };
  const buttons = [
    part("tap and long press"), ...[1, 2, 3, 4, 6].flatMap((look) => [...tap(look), ms(900), ...tap(look), ms(1300), ...long(look), ms(800), ...tap(look), ms(300)]),
    part("Start on Beat and the solo group"), ...tap(1), ms(200), ...tap(5), ms(900), ...long(5), ms(700), ...tap(5), ...tap(1), ms(1500),
  ];
  return [...show(address), ...buttons.map(of)];
};

export const presses = (address, { seeds = [1, 2, 3], count = 150 } = {}) => [...show(address), ...execute, ...controller, ...song, ...seeds.flatMap((seed) => chance(seed, count))];
