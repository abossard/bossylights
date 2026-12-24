import type { Locator, Page } from "@playwright/test";
import { spawn } from "node:child_process";
import { copyFileSync, readFileSync } from "node:fs";
import { connect as connectSocket, type Socket } from "node:net";
import { createInterface } from "node:readline";
import { isDeepStrictEqual } from "node:util";
import type { Command } from "../../ui/src/engine-api.ts";
import { framePeriod, pictureWhere, query, send, sent } from "../api";
import { timeOf } from "../checks";
import { recordCommands, sentBy } from "../commands";
import { inOptions, recordCue2 } from "../cue-stacks";
import { breakBeat, breakBeatAt, clickAt, CLICK_GAP_MS, clickTrack, giveSamples, listInputs } from "../click-track";
import { type Clock, expect, test } from "../engine";
import type { Network } from "../ddp";
import type { Frame } from "../frames";
import { beatAfter, beatMarkOf, cellOf, checkLayout, expectNoBeat, expectNumberOnly, openTempo, pressUndo, programmerOf, putTapTempo, showLayout, tempoControlsOf, useLayout } from "../layout";
import { linkCounts } from "../load";
import { afterEngine, afterFile, afterTransitions, settled } from "../settled";
import { giveOs2l, readBytes, readRecording, reports } from "../virtualdj";
import { waited } from "../waits";

// BEAT-CLICK-TRACK (FR5, DP5): the crate `beat-input` gives the clock the beats of the sound that the engine hears, with the tempo source Audio.
// In virtual time no audio device is open. The test gives the engine the samples of the sound click_120 by engine time (`e2e/click-track.ts`): a kick on each beat of 120 beats a minute.
// The operator records a cue stack, gives its button the Start Beat, and saves the show. Two new engines open copies of that show. In each of them the operator types the tempo 60,
// selects the tempo source Audio, the test gives the samples, and the operator presses the button a quarter beat after a click. The look starts in the DMX frame on the next click.
// Each kick event of the analysis is a beat of the source Audio, and its time is the end of its block less the delay of the kick (61.15 ms). The kick events of click_120 come 3 or 4 blocks
// (50 or 67 ms) after their click, so the time of each beat is 11 ms before its click or 6 ms after it, and the look starts in 35 ms of the click (AUDIO-LOCK).
// Without the delay the time of each beat would be 50 ms or more after its click. The DMX frames of the 2 runs are equal.
// The route `POST /test/samples?time=<ms>` takes the bytes of the samples (A 159, `decisions/beat-audio-and-song.md`; `e2e/click-track.ts`).
//
// START-AUDIO-SWITCH (owner answer q1 of the song time review, 2026-12-19): Execute has the switch "Start on audio beats" beside the Tempo source. It is off at first, and the show file keeps it.
// While it is off, a button with Start Beat starts at once while the Tempo source is Audio. While it is on, the button waits for the next click, as above. The beats of Audio drive FX in both states.
// In each run the operator selects Audio and reads the switch: it is off. The kicks set the tempo of the clock with the switch off. The operator turns the switch on, and the press waits for the next click (the checks above).
// Then the operator stops the cue stack and turns the switch off. A press a quarter beat after a later click starts the cue stack in the first frame after the press, and not on the next click.
// The same press on a button with Start Bar starts it in the first frame after the press too: with the switch on it waits for the next bar of Audio, which `exec-grid.spec.ts` checks.
// A Wave on the Strobe, which the desk has no control to play (as in TEMPO-TAP), goes at the tempo of the kicks of click_120 and not at the tempo 60 that the operator typed: the beats of Audio drive FX with the switch off.
// The first run turns the switch on and saves the show, the second run leaves it off and saves the show. A new engine opens each file: the switch shows the same value, and the press on the button shows it:
// with the switch on the cue stack starts on the next click, and with the switch off it starts at once.

// VDJ-OS2L-LINK (FR5, DP5): the desk listens for VirtualDJ on TCP port 9996 and announces the Bonjour service `_os2l._tcp`, as the QLC+ fork does. The bytes of the connection go to the decoder of the crate `os2l`:
// a beat message is a beat of the source VirtualDJ with its stamp as its time, its bpm as its tempo, and its change and pos, and a song message is the tempo of the song.
// In virtual time no code opens a socket: the test gives the bytes of `e2e/recordings/virtualdj-os2l.tsv` by engine time (`giveOs2l` of `e2e/virtualdj.ts`, `POST /test/os2l?time=<ms>`).
// The recording has beat messages and `subscribed` messages and no song message, so the test adds a song message with the tempo of the master deck at each line where that tempo changes.
// The operator records a cue stack with the UV wash, types the tempo 60 and selects VirtualDJ. The tempo stays 60 until the bytes come. The tempo of the first song message, 125.996948, is then the tempo of the clock.
// The first beat message has bpm 126 and change: the grid has a beat at its stamp, and the tempo is 126, not the 127.66 of the time between the first 2 beats. At the change of track (pos 1) and at the change of tempo (pos 54, bpm 135.84)
// the operator gives the button Start Beat: the DMX frame of the look is on the next beat of the grid, or on the beat with change if it comes first. Then Start Bar: the look waits through the beat before the bar and starts on the beat
// with pos 4 and pos 56, the next multiple of 4. The test checks the frames of the output (debug mode and the frame log) and the tempo of the clock, as the test VDJ-BEATS of `exec-grid.spec.ts` does for the debug route `POST /test/beats`.
// With the real-time clock a second test checks the service. The port and the name come from the flags `--os2l <address>` and `--os2l-name <name>` of the engine: the desk keeps port 9996 and the name Bossylights,
// and the engine of each test gets a free port and its own name (`os2lFlags` of `e2e/engine.ts`), so a desk of the owner with VirtualDJ runs during a test run. The test browses with `dns-sd -B _os2l._tcp`, resolves its own name with `dns-sd -L`,
// and sends the bytes of a connection to the port that the service names.
//
// CHASE-BEATS (Q17; owner, 2026-12-22): with the Time unit Beats in the options of a cue stack, the Fade in and the Hold of each cue count beats of the desk, and a chase that starts on the beat stays on the beat of each Tempo source.
// The operator records Cue 2 of Cue stack 1, the UV wash at 50%, and selects Beats. With VirtualDJ, each cue takes 1 beat, half of it as Fade in. The beats have the tempo 126, then a beat with `change` and the tempo 135.84 comes
// before its time. Each beat starts 1 new cue. At the beat with `change` the chase goes faster until the next beat, so its new cue comes less than half a beat after it, and no value jumps. Then the operator selects Number and
// taps twice in the middle of a fade: the new cues come on the beats of the second tap. With Audio and the sound click_120, a cue with the Fade in 0 and the Hold 1 is a jump on each click.
// A start that does not wait for the beat goes to the beat too, when the button has Start Beat: with the switch Start on audio beats off, and with the fader of the cue stack, the chase starts between 2 beats and its next cues come on the beats. `chase.spec.ts` checks the tempo that the operator types.
//
// VDJ-LINK-LATENCY (owner, 2026-12-20: "yes, keep the histogram, do that for the link as well"; A 186): the link reports its load as each running part does, in the field `link` of `load` in the picture, of the request `Load`
// and of `GET /load` (`e2e/load.ts`): `latency` is the `Summary` of the time from the arrival of the bytes of a message to the engine frame that uses its beat or its tempo, `work` is the `Summary` of the work of the decoder
// for a message, and `refused` is the number of messages that the decoder stops. Execute shows the line Load with the Link, Count, Median, 95th percentile and Worst, while the Tempo source is VirtualDJ.
// The first test gives the bytes of the recording, the 4 song messages and the 3 stock beat messages by engine time, as above. Before the first message the link reports nothing, and Execute shows no Load.
// After the last frame the latency counts each message with a beat or a tempo: the 164 beat messages, the 4 song messages and the 3 stock beat messages (a `subscribed` message gives none), and Execute shows that count.
// The work counts each message that the decoder read to its end, the 354 `subscribed` messages too. The recording has no broken message, so `refused` is 0. Then the test gives 2 broken messages, which the grammar of JSON stops:
// `refused` is 2 and the other counts stay. Execute shows the line only while the Tempo source is VirtualDJ. The test asserts no time: in virtual time the latency is the timing that the test gives.
// The second test, with the real-time clock, checks the same report for the path of the socket.
//
// VDJ-DECKS (owner, 2026-12-17): the desk asks VirtualDJ for the state of its decks with `subscribe`, and mirrors the `subscribed` messages. The view Song list of the layout Song has the region "Decks" at its bottom:
// one group "Deck <n>" for each deck that VirtualDJ has, with the title, the artist, Plays, Stopped or No song, Master deck, the BPM, the time that passed and the length, the time that remains, and the Beat.
// Below the decks are the meter "Crossfader", from 0 to 100, and the field "Report period" in ms, from 1 to 1000 and 10 at first. With no connection, Decks says "VirtualDJ is not connected" and shows no deck.
// The first test gives the bytes of the recording by engine time. The recording has no artist, no time, no eject and no number of decks: the test adds these reports to its lines, and a deck 3 that repeats deck 1,
// because VirtualDJ answers for a deck that it does not have with the values of another deck. The lights stay the same all the time.
// The second test, with the real-time clock, reads the `subscribe` messages of the desk on the socket.

const OUTPUT = 12;

/** Each channel of universe 1 that is not 0, with its value, for example { "1/21": 5 }. */
type Lit = Record<string, number>;

const litOf = (channels: number[]): Lit => Object.fromEntries(channels.flatMap((value, at): [string, number][] => (value > 0 ? [[`1/${at + 1}`, value]] : [])));

/** The output at rest: only the colour macro of the Mover, 5 at 1/21. */
const REST: Lit = { "1/21": 5 };
/** The UV wash of the garage rig (Q58) has its dimmer at 1/27: full intensity gives 255. */
const UV_FULL: Lit = { ...REST, "1/27": 255 };

/** Cue 1 of Cue stack 1 gives 1/27 at 255, and Cue 2, the UV wash at 50%, gives 128 (CHASE-BEATS). */
const UV = 27;
const CUE_VALUES = [255, 128];
/** The choices of the setting "Time unit" in the options of a cue stack. Seconds is the first value. */
const TIME_UNITS = ["Seconds", "Beats"];

/** A beat of the grid in 35 ms of a beat of the sound is locked to it (AUDIO-LOCK, as the spike clock measures it). */
const LOCKED_MS = 35;

/** The engine time of the first sample of the sound, in ms: 6 frames of the output, so that each click comes on the time of a frame. It is not the engine time of the request that gives the samples. */
const FIRST_SAMPLE_MS = 100;

/** The operator presses the button a quarter beat after this click (the first click is 0): 10 s of the sound. The tempo and the grid have settled then. */
const PRESS_AFTER = 20;

/** The tempo of the sound click_120 in beats a minute. */
const CLICK_BPM = 60_000 / CLICK_GAP_MS;

/** The group Side holds the Strobe, and the Wave on it is the look 2 (Cue stack 1 is the look 1). One beat of the Wave goes from Red 240 to Blue 240 and back (TEMPO-TAP). */
const SIDE = "Side";
const WAVE_LOOK = 2;
/** The Strobe at 1/81 to 1/87: Red at 1/81 and Blue at 1/83. */
const RED = 81;
const BLUE = 83;
/** The two swatches of the Wave: Red 240 and Blue 240, as the 16 bit values of the engine (240 * 257). */
const SWATCHES = [
  { red: 240 * 257, green: 0, blue: 0 },
  { red: 0, green: 0, blue: 240 * 257 },
];
/** The engine time after the start of the Wave at which the test reads it, in ms: a sixth of a beat at 120 beats a minute. */
const WAVE_READ_MS = 500 / 6;

/** The setting "Start" of a button: when its cue stack starts after a press. */
type Start = "Now" | "Beat" | "Bar";
const STARTS: Start[] = ["Now", "Beat", "Bar"];

/** The choice "Tempo source" beside "Tempo" in Execute. Number is the first value. */
type Source = "Number" | "Audio" | "VirtualDJ";
const SOURCES: Source[] = ["Number", "Audio", "VirtualDJ"];

/** The desk of a run: the page, its engine and engine time, the debug mode of its output in the UI, and the frames that the output sent. */
type Desk = { page: Page; engine: string; clock: Clock; debug: Locator; output: () => Frame[] };

/** The debug mode of the output (Q50): each channel of universe 1 that is not 0. */
async function litAt(engine: string) {
  const { first, bytes } = await sent(engine, OUTPUT);
  return { first, full: bytes.length >= 512, lit: litOf(bytes) };
}

/** Checks the debug mode in the UI: each channel of `lit` with its value, and no other channel that is not 0. */
async function expectLit(debug: Locator, lit: Lit) {
  const page = debug.page();
  await useLayout(page, "Outputs");
  await expect(debug.locator("[data-channel]")).toHaveCount(Object.keys(lit).length);
  for (const [channel, value] of Object.entries(lit)) await expect(debug.locator(`[data-channel="${channel}"]`)).toHaveAttribute("data-value", String(value));
  await useLayout(page, "Show");
}

/** Checks the output at `engine` and the debug mode in the UI: `lit`. */
async function expectOutput(engine: string, debug: Locator, lit: Lit) {
  await afterEngine(() => litAt(engine)).toEqual({ first: 1, full: true, lit });
  await expectLit(debug, lit);
}

/** Moves the Intensity fader to `percent`: from 100% down in steps of 10%. */
async function intensityTo(page: Page, percent: number) {
  await useLayout(page, "Programmer");
  const intensity = programmerOf(page).getByRole("slider", { name: "Intensity" });
  await intensity.focus();
  await intensity.press("End");
  for (let at = 100; at > percent; at -= 10) await intensity.press("PageDown");
  await expect(intensity).toHaveAttribute("aria-valuenow", String(percent));
}

/** Presses the toggle button `button` and checks that it is then `pressed`. */
async function toggle(button: Locator, pressed: boolean) {
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", String(pressed));
}

/** Turns on the debug mode of the DDP output to `to` in the output list. */
async function debugOf(page: Page, to: string) {
  await useLayout(page, "Outputs");
  const line = page.getByTestId("outputs").getByRole("listitem").filter({ hasText: `DDP to ${to}` });
  await line.getByRole("button", { name: "Debug" }).click();
  const debug = line.getByTestId(`debug-${OUTPUT}`);
  await expect(debug).toHaveCount(1);
  await useLayout(page, "Show");
  return debug;
}

/** The name of the button of the cue stack `name`: it starts with the name of the cue stack. */
const named = (name: string) => new RegExp(`^${name}\\b`);

/** In the programmer, presses the fixture button `fixture`, sets the intensity to `percent` and presses Record. Before Record the output sends `lit`. */
async function recordCue(page: Page, engine: string, debug: Locator, fixture: string, percent: number, lit: Lit) {
  await useLayout(page, "Programmer");
  const programmer = programmerOf(page);
  const button = programmer.getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: fixture, exact: true });
  await toggle(button, true);
  await intensityTo(page, percent);
  await expectOutput(engine, debug, lit);
  await useLayout(page, "Programmer");
  await programmer.getByRole("button", { name: "Record", exact: true }).click();
  await expect(button).toHaveAttribute("aria-pressed", "false");
  await useLayout(page, "Show");
}

/** Types `value` in the field `field` and presses Enter. */
async function setField(field: Locator, value: number) {
  await field.fill(String(value));
  await field.press("Enter");
}

/** Checks the choice `name` below `root`: each of `all`, and only `picked` is selected. */
async function expectChoice(root: Locator, name: string, all: string[], picked: string) {
  const choice = root.getByRole("radiogroup", { name, exact: true });
  await expect(choice.getByRole("radio")).toHaveCount(all.length);
  for (const each of all) await expect(choice.getByRole("radio", { name: each, exact: true })).toHaveAttribute("aria-checked", String(each === picked));
}

/** Selects `picked` in the choice `name` below `root`. */
async function choose(root: Locator, name: string, picked: string) {
  await root.getByRole("radiogroup", { name, exact: true }).getByRole("radio", { name: picked, exact: true }).click();
}

/** Runs `act`, a press in the UI, and gives the commands that the page sent. It waits until the engine has run the frame of each command: in virtual time each command runs 1 engine frame. */
async function operated(desk: Desk, act: () => Promise<void>) {
  const frames = (await query(desk.engine)).state.frame;
  const commands = await sentBy(desk.page, act);
  await afterEngine(async () => (await query(desk.engine)).state.frame).toBeGreaterThanOrEqual(frames + commands.length);
  return commands;
}

/** The element "Load" of Execute (VDJ-LINK-LATENCY, A 186). It shows only while the Tempo source is VirtualDJ and the link has a latency to report. */
const loadOf = (execute: Locator) => tempoControlsOf(execute.page()).getByLabel("Load", { exact: true });

/**
 * The count that the line Load of Execute shows for the Link (A 186): `Link: Count <n>, Median <n> ns, 95th percentile <n> ns, Worst <n> ns`, each time in whole ns with digits only, and no other part in the line.
 * It reads no time. A line with another text comes back as that text, so that the failure shows it.
 */
async function shownLink(execute: Locator): Promise<number | string> {
  const text = (await loadOf(execute).innerText()).trim();
  const found = /^Link\W+Count\D*?(\d+)\D+Median\D*?\d+\s*ns\D+95th percentile\D*?\d+\s*ns\D+Worst\D*?\d+\s*ns$/.exec(text);
  return found === null ? `no Link with Count, Median, 95th percentile and Worst, each time in ns, and nothing else: "${text}"` : Number(found[1]);
}

/** The operator presses `source` in the choice "Tempo source" in Execute. The choice shows it. */
async function selectSource(desk: Desk, execute: Locator, source: Source) {
  expect(await tempoControlsOf(execute.page()).getByRole("radiogroup", { name: "Tempo source", exact: true }).count(), "Execute has the choice Tempo source").toBe(1);
  await operated(desk, () => choose(tempoControlsOf(execute.page()), "Tempo source", source));
  await expectChoice(tempoControlsOf(execute.page()), "Tempo source", SOURCES, source);
}

/** Presses "Cue stack options", then the button of the cue stack `name`: its options show. The press on the button does not start the cue stack. */
async function optionsOfButton(execute: Locator, name: string) {
  await toggle(execute.getByRole("button", { name: "Cue stack options", exact: true }), true);
  await execute.getByRole("button", { name: named(name) }).click();
  const options = execute.page().getByRole("region", { name: `Options of ${name}`, exact: true });
  await expect(options).toBeVisible();
  return options;
}

/** The operator presses `start` in the choice "Start" in the options of the cue stack `name`. The choice shows it. */
async function setStart(execute: Locator, name: string, start: Start) {
  const options = await optionsOfButton(execute, name);
  expect(await options.getByRole("radiogroup", { name: "Start", exact: true }).count(), "the options of the cue stack have the choice Start").toBe(1);
  await choose(options, "Start", start);
  await expectChoice(options, "Start", STARTS, start);
  await toggle(execute.getByRole("button", { name: "Cue stack options", exact: true }), false);
}

/** In the options `options` of a cue stack, the operator presses Beats in the choice "Time unit". Before the press it shows Seconds. */
async function countBeats(options: Locator) {
  expect(await options.getByRole("radiogroup", { name: "Time unit", exact: true }).count(), "the options of the cue stack have the choice Time unit").toBe(1);
  await expectChoice(options, "Time unit", TIME_UNITS, "Seconds");
  await choose(options, "Time unit", "Beats");
  await expectChoice(options, "Time unit", TIME_UNITS, "Beats");
}

/** The operator saves the show as the file `file` with "Save as…" in Show file. */
async function saveAs(page: Page, file: string) {
  await useLayout(page, "Outputs");
  const showFile = page.getByRole("region", { name: "Show file", exact: true });
  await showFile.getByRole("button", { name: "Save as…", exact: true }).click();
  await showFile.getByRole("textbox", { name: "New file on the engine", exact: true }).fill(file);
  await showFile.getByRole("button", { name: "Save here", exact: true }).click();
  await expect(showFile.getByRole("textbox", { name: "New file on the engine", exact: true })).toHaveCount(0);
  await expect(showFile.getByRole("alert")).toHaveCount(0);
  await expect(showFile.getByRole("status")).toHaveText("Autosave on");
}

/** Moves the engine time on to `time`. It does nothing when the engine time is later. */
async function toTime(clock: Clock, time: number) {
  const now = await clock.now();
  if (time > now) await clock.advance(Math.ceil(time - now));
}

/** START-AUDIO-SWITCH: the switch "Start on audio beats" beside the Tempo source in Execute. It is a button that is pressed while the switch is on. */
const switchOf = (execute: Locator) => tempoControlsOf(execute.page()).getByRole("button", { name: "Start on audio beats", exact: true });

/** Checks that Execute has the switch Start on audio beats, and that it is on or off. */
async function expectSwitch(execute: Locator, on: boolean) {
  expect(await switchOf(execute).count(), "Execute has the switch Start on audio beats").toBe(1);
  await expect(switchOf(execute)).toHaveAttribute("aria-pressed", String(on));
}

/** BEAT-MARKS: the cell of Execute, column and row, in which the operator puts a Tap. */
const TAP_CELL = [2, 1] as const;

/** BEAT-MARKS: the 2 places with a Tap and its Beat marks: the controls of the tempo, and the cell of Execute. */
const tapPlacesOf = (page: Page) => [tempoControlsOf(page), cellOf(page, ...TAP_CELL)];

/** BEAT-MARKS: the beats of the bar, 1 to 4, that the lit marks of the 2 places show. */
const marksOf = (page: Page) => Promise.all(tapPlacesOf(page).map(beatMarkOf));

/** BEAT-MARKS: the lit mark beside the Tap of the controls of the tempo and the lit mark in the cell are the beat `beat` of the bar, 1 to 4. */
const expectMark = (page: Page, beat: number, why: string) => afterTransitions(page, () => marksOf(page), why).toEqual([beat, beat]);

/** BEAT-MARKS: the text "No beat" shows, or not. Each Tap says "Number only" while the Tempo source is not Number. */
async function expectSilent(page: Page, noBeat: boolean, numberOnly = true) {
  await expectNoBeat(page, noBeat);
  for (const place of tapPlacesOf(page)) await expectNumberOnly(place.getByRole("button", { name: "Tap", exact: true }), numberOnly);
}

/** The operator presses the switch Start on audio beats, which is not `on` before. The switch shows `on` after the press. */
async function pressSwitch(desk: Desk, execute: Locator, on: boolean) {
  await expectSwitch(execute, !on);
  await operated(desk, () => switchOf(execute).click());
  await expectSwitch(execute, on);
}

/** In the programmer, presses the fixture button `fixture`, types the name `name` and presses Store group. Then the selection is clear. */
async function storeGroup(page: Page, fixture: string, name: string) {
  await useLayout(page, "Programmer");
  const programmer = programmerOf(page);
  const button = programmer.getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: fixture, exact: true });
  await toggle(button, true);
  await programmer.getByLabel("Group name", { exact: true }).fill(name);
  await programmer.getByRole("button", { name: "Store group", exact: true }).click();
  await expect(programmer.getByRole("group", { name: "Groups", exact: true }).getByRole("button", { name, exact: true })).toHaveCount(1);
  await toggle(button, false);
  await useLayout(page, "Show");
}

/** The engine that opens a show file in a new engine: its address and its clock. */
type Reopen = (show: string) => Promise<{ engine: string; clock: Clock }>;

/** Opens the show file `copy` in a new engine and shows it in the page, with the debug mode of the output that sends to `address` and the controls of the tempo in Execute. The output is at rest. */
async function openDesk(page: Page, reopen: Reopen, copy: string, address: string, output: () => Frame[]): Promise<Desk> {
  const { engine, clock } = await reopen(copy);
  await page.goto(`/?engine=ws://${engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  await recordCommands(page);
  const debug = await debugOf(page, address);
  await expectOutput(engine, debug, REST);
  await openTempo(page);
  return { page, engine, clock, debug, output };
}

/**
 * The operator presses `stack` a quarter beat after the click `after` of the sound, while the output is at rest. The cue stack runs, and the output sends the UV wash at full from its first lit frame
 * until 60 ms after the next click. It gives each frame of the output from the press on, the index of the first lit frame, and the engine time of the next click.
 */
async function pressAfterClick(desk: Desk, stack: Locator, after: number) {
  const { engine, clock, output } = desk;
  const next = clickAt(FIRST_SAMPLE_MS, after + 1);
  await toTime(clock, clickAt(FIRST_SAMPLE_MS, after) + CLICK_GAP_MS / 4);
  expect((await litAt(engine)).lit, `the output before the press after click ${after}`).toEqual(REST);
  const first = output().length;
  await operated(desk, () => stack.click());
  await toTime(clock, next + 60);
  const rows = output().slice(first).map((frame) => ({ t: timeOf(frame), channels: frame.channels }));
  const at = rows.findIndex((row) => !isDeepStrictEqual(litOf(row.channels), REST));
  expect(at, `the cue stack started after the press after click ${after}`).toBeGreaterThanOrEqual(0);
  expect(rows.slice(at).every((row) => isDeepStrictEqual(litOf(row.channels), UV_FULL)), "the first lit frame and each frame after it send the UV wash at full").toBe(true);
  await expect(stack).toHaveAttribute("aria-pressed", "true");
  await expectLit(desk.debug, UV_FULL);
  return { rows, at, next };
}

/** Checks a press that waited for a click: the output was at rest until 35 ms before the next click, and the first lit frame is in 35 ms of the next click. */
function expectWaited({ rows, at, next }: Awaited<ReturnType<typeof pressAfterClick>>) {
  expect(at, "with the switch on the output waited for the next click").toBeGreaterThan(0);
  expect(Math.abs(rows[at].t - next), "the first frame of the cue stack is in 35 ms of the next click").toBeLessThanOrEqual(LOCKED_MS);
}

/** Checks a press that did not wait: the first frame after the press is lit, long before the next click. */
function expectAtOnce({ rows, at, next }: Awaited<ReturnType<typeof pressAfterClick>>) {
  expect(at, "with the switch off the first frame after the press sends the cue stack").toBe(0);
  expect(rows[0].t, "with the switch off the cue stack did not wait for the next click").toBeLessThan(next - CLICK_GAP_MS / 2);
}

/** Sends `command` and gives the play that the engine started. */
async function started(engine: string, command: Command) {
  const reply = await send(engine, command);
  expect(reply, JSON.stringify(command)).toHaveProperty("Started");
  return (reply as Extract<typeof reply, { Started: unknown }>).Started.play;
}

/**
 * FX follow the beats of Audio: the Wave starts 200 ms after the click `after`, and the test reads its colour after `WAVE_READ_MS`, the first frame at or after that time. The tempo of the kicks of click_120 is 120 beats a minute,
 * so the Wave has gone a sixth of a beat: Blue 80 and Red 160, in 2 of it for the rounding of the frame and of the tempo of the kicks. At the tempo 60 that the operator typed it would be Blue 40.
 * Then the Wave stops, and the output goes back to rest.
 */
async function expectWaveAtAudioTempo(desk: Desk, after: number) {
  const { engine, clock, output, debug } = desk;
  await toTime(clock, clickAt(FIRST_SAMPLE_MS, after) + 200);
  expect((await litAt(engine)).lit, "the output before the Wave").toEqual(REST);
  const first = output().length;
  const play = await started(engine, { StartLook: { look: WAVE_LOOK } });
  await clock.advance(Math.ceil(WAVE_READ_MS) + (await framePeriod(engine)));
  const wave = output().slice(first);
  const start = timeOf(wave[0]);
  const read = wave.find((frame) => timeOf(frame) - start >= WAVE_READ_MS);
  expect(read, "the output sent a frame after the start of the Wave").toBeDefined();
  const beats = ((timeOf(read!) - start) * CLICK_BPM) / 60_000;
  expect(beats, "the Wave is in its first half beat at the time of the reading").toBeLessThan(0.5);
  expect(Math.abs(read!.channels[BLUE - 1] - 480 * beats), "Blue of the Wave goes at the tempo of the kicks, 120 beats a minute").toBeLessThanOrEqual(2);
  expect(Math.abs(read!.channels[RED - 1] - (240 - 480 * beats)), "Red of the Wave goes at the tempo of the kicks, 120 beats a minute").toBeLessThanOrEqual(2);
  expect(await send(engine, { StopLook: { play } })).toBe("Accepted");
  await clock.advance(await framePeriod(engine));
  await expectOutput(engine, debug, REST);
}

/** The clicks of the sound for which the chase in beats runs. */
const CHASE_CLICKS = 8;

/** CHASE-BEATS: the operator stops Cue stack 1, records its Cue 2 and selects Beats. A new cue has the Fade in 0 and the Hold 1, so each cue is a jump on a beat. */
async function recordChase({ page, engine, debug }: Desk, stack: Locator) {
  await toggle(stack, false);
  await expectOutput(engine, debug, REST);
  await recordCue2(page, "UV wash", 50, 1);
  await inOptions(page, 1, countBeats);
  await expectOutput(engine, debug, REST);
}

/**
 * CHASE-BEATS: the Tempo source is Audio and the button of the chase has Start Beat. The operator presses the button a quarter beat after a click. When it `waits`, the switch Start on audio beats is on, and Cue 1 comes on the next click.
 * With the switch off Cue 1 comes at once. In both, each of the next clicks gives 1 new value, and its first frame is in 35 ms of the click. Then the button stops the chase.
 */
async function expectChaseOnClicks(desk: Desk, stack: Locator, waits: boolean) {
  const { engine, clock, debug, output } = desk;
  const from = Math.ceil(((await clock.now()) - clickAt(FIRST_SAMPLE_MS, 0)) / CLICK_GAP_MS);
  await toTime(clock, clickAt(FIRST_SAMPLE_MS, from) + CLICK_GAP_MS / 4);
  const last = output().length - 1;
  await operated(desk, () => stack.click());
  await toTime(clock, clickAt(FIRST_SAMPLE_MS, from + CHASE_CLICKS) + 60);
  const jumps = output()
    .slice(last)
    .map((frame) => ({ t: timeOf(frame), value: frame.channels[UV - 1] }))
    .filter(({ value }, at, rows) => at > 0 && value !== rows[at - 1].value);
  const atOnce = waits ? 0 : 1;
  expect(jumps.map(({ value }) => value), "each click gives 1 new cue").toEqual(Array.from({ length: atOnce + CHASE_CLICKS }, (_, n) => CUE_VALUES[n % CUE_VALUES.length]));
  if (!waits) expect(jumps[0].t, "with the switch off the chase did not wait for the next click").toBeLessThan(clickAt(FIRST_SAMPLE_MS, from + 1) - CLICK_GAP_MS / 2);
  for (const [n, { t }] of jumps.slice(atOnce).entries())
    expect(Math.abs(t - clickAt(FIRST_SAMPLE_MS, from + 1 + n)), `the first frame of the new cue at click ${n + 1} after the press is in 35 ms of it, with the switch ${waits ? "on" : "off"}`).toBeLessThanOrEqual(LOCKED_MS);
  await toggle(stack, false);
  await expectOutput(engine, debug, REST);
}

/** What a run gives: each frame of the output from the press on, with its engine time and its channels, and the index of the first frame that is not at rest. */
type Run = { rows: Array<{ t: number; channels: number[] }>; at: number; off: { rows: Array<{ t: number; channels: number[] }>; at: number } };

test("With the tempo source Audio and the samples of the sound click_120 by engine time, a button with Start Beat starts in the DMX frame on the next click, within 35 ms of it, and a second engine with the same show gives equal DMX frames. With the switch Start on audio beats off it starts in the first frame after the press, FX still follow the beats of Audio, and the show file keeps the switch. A chase with the Time unit Beats gives 1 new cue on each click, also when it starts at once between 2 clicks. The desk says No beat until the first click, and the Beat marks go on by 1 with each click", { tag: ["@BEAT-CLICK-TRACK", "@START-AUDIO-SWITCH", "@EXECUTE-LOOK", "@EXECUTE-FILL", "@TEMPO-LIVE", "@CHASE-BEATS", "@BEAT-MARKS"] }, async ({ page, engine, frames, network, reopen }, testInfo) => {
  test.slow();
  const device = await network.plug("Strip");
  const output = () => frames().filter((frame) => frame.device === device.name);
  await page.goto(`/?engine=ws://${engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  await recordCommands(page);

  // The output of OUT-DDP at 60 frames a second, in debug mode. The output is at rest.
  expect(await send(engine, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: "60" } })).toBe("Accepted");
  const debug = await debugOf(page, device.address);
  await expectOutput(engine, debug, REST);

  // Record the UV wash at full: Cue stack 1 runs. Press its button to stop it. Then the operator gives its button the Start Beat.
  const execute = page.getByRole("region", { name: "Execute", exact: true });
  await recordCue(page, engine, debug, "UV wash", 100, UV_FULL);
  const stack = execute.getByRole("button", { name: named("Cue stack 1") });
  await toggle(stack, false);
  await expectOutput(engine, debug, REST);
  await setStart(execute, "Cue stack 1", "Beat");
  // BEAT-MARKS: the operator puts a Tap in a cell. The show file keeps it for each run.
  await putTapTempo(page, ...TAP_CELL);

  // The group Side holds the Strobe. The desk has no control that makes or plays a Wave (FX-2D replaces it), so the test makes the Wave through the engine API, as TEMPO-TAP does.
  await storeGroup(page, "Strobe", SIDE);
  expect(await send(engine, { PutPattern: { look: WAVE_LOOK, name: "Side wave", pattern: { Wave: { target: { Group: { group: SIDE } }, period: 1, palette: { Inline: SWATCHES } } } } })).toBe("Accepted");

  // The operator saves the show with "Save as…": the file holds the Start Beat. Each run opens its own copy of the file in a new engine.
  // The copies are made before the first run: the first run removes the outputs of this engine, and this engine saves that into its file.
  const saved = testInfo.outputPath("click-track.bossylights");
  await saveAs(page, saved);
  await afterFile(saved, () => readFileSync(saved, "utf8").includes('"Beat"')).toBe(true);
  const [copyOne, copyTwo] = ["run-one", "run-two"].map((name) => {
    const copy = testInfo.outputPath(`${name}.bossylights`);
    copyFileSync(saved, copy);
    return copy;
  });

  /**
   * One run in a new engine with a copy of the show: the output is at rest and Cue stack 1 does not run. The operator types the tempo 60 and selects the tempo source Audio.
   * The test gives the samples of click_120 with the engine time 100 ms for the first sample. Each frame of the output until the press is at rest: the beats alone start no cue stack.
   * The tempo of the clock is not 60 any more. The operator presses the button of Cue stack 1 a quarter beat after the click `PRESS_AFTER`.
   * The output stays at rest until 40 ms before the next click. The first frame that is not at rest sends the UV wash at full in all channels, and each frame after it too.
   * The first frame is in 35 ms of the next click.
   * START-AUDIO-SWITCH: the switch Start on audio beats is off after the operator selects Audio. The kicks set the tempo with the switch off. The operator turns it on before the press that waits.
   * Then the operator stops the cue stack and turns the switch off: the next press starts the cue stack in the first frame after it, and a Wave goes at the tempo of the kicks.
   * Last the operator turns the switch to `final`, saves the show and opens it in a new engine: the switch is `final`, and a press shows what it does.
   */
  const listen = async (copy: string, name: string, final: boolean): Promise<Run> => {
    const desk = await openDesk(page, reopen, copy, device.address, output);
    const { engine: AGAIN, clock, debug: debugAgain } = desk;
    await expect(stack).toHaveAttribute("aria-pressed", "false");

    const tempo = tempoControlsOf(page).getByRole("spinbutton", { name: "Tempo", exact: true });
    await setField(tempo, 60);
    await expect(tempo).toHaveValue("60");
    await afterEngine(async () => (await query(AGAIN)).state.clock.bpm).toBe(60);
    await selectSource(desk, execute, "Audio");
    await expectSwitch(execute, false);
    await expectSilent(page, true);

    await giveSamples(AGAIN, clickTrack(), FIRST_SAMPLE_MS);
    await clock.now();
    const given = output().length;
    // BEAT-MARKS: the text "No beat" goes with the beats of Audio. A quarter beat after each click the lit mark is the next beat. The first beat of a bar is free with Audio.
    let mark = 0;
    for (let click = PRESS_AFTER - 4; click <= PRESS_AFTER; click += 1) {
      await toTime(clock, clickAt(FIRST_SAMPLE_MS, click) + CLICK_GAP_MS / 4);
      if (mark === 0) await afterTransitions(page, async () => ([mark] = await marksOf(page))[0]).toBeGreaterThan(0);
      else await expectMark(page, (mark = beatAfter(mark)), `click ${click} lights the next mark`);
    }
    await expectSilent(page, false);
    expect((await litAt(AGAIN)).lit, "the output before the press").toEqual(REST);
    const before = output().slice(given).map((frame) => litOf(frame.channels));
    expect(before.length, "the output sent frames while the samples came").toBeGreaterThan(0);
    expect(before.every((lit) => isDeepStrictEqual(lit, REST)), "each frame while the samples came and before the press is at rest").toBe(true);
    expect((await query(AGAIN)).state.clock.bpm, "the kicks of the sound set the tempo of the clock: it is not the tempo that the operator typed").not.toBeCloseTo(60, 0);

    // The switch is off, and the beats of Audio drive the clock. The operator turns the switch on.
    await pressSwitch(desk, execute, true);

    // The operator presses the button: the cue stack waits for the next click.
    const next = clickAt(FIRST_SAMPLE_MS, PRESS_AFTER + 1);
    const first = output().length;
    await operated(desk, () => stack.click());
    await toTime(clock, next - 40);
    expect((await litAt(AGAIN)).lit, "the output 40 ms before the next click").toEqual(REST);
    await toTime(clock, next + 60);
    expect((await litAt(AGAIN)).lit, "the output after the next click").toEqual(UV_FULL);
    const rows = output().slice(first).map((frame) => ({ t: timeOf(frame), channels: frame.channels }));
    const at = rows.findIndex((row) => !isDeepStrictEqual(litOf(row.channels), REST));
    expect(at, "the output waited for the next click").toBeGreaterThan(0);
    expect(rows.slice(at).every((row) => isDeepStrictEqual(litOf(row.channels), UV_FULL)), "the first frame that is not at rest and each frame after it send the UV wash at full").toBe(true);
    expect(Math.abs(rows[at].t - next), "the first frame of the cue stack is in 35 ms of the next click: the delay of the kick is off the time of each beat").toBeLessThanOrEqual(LOCKED_MS);
    await expect(stack).toHaveAttribute("aria-pressed", "true");
    await expectLit(debugAgain, UV_FULL);

    // START-AUDIO-SWITCH: the operator stops the cue stack and turns the switch off. A press a quarter beat after a later click starts the cue stack in the first frame after the press.
    await toggle(stack, false);
    await expectOutput(AGAIN, debugAgain, REST);
    await pressSwitch(desk, execute, false);
    const off = await pressAfterClick(desk, stack, PRESS_AFTER + 3);
    expectAtOnce(off);
    await toggle(stack, false);
    await expectOutput(AGAIN, debugAgain, REST);

    // The same with Start Bar: with the switch off the cue stack starts in the first frame after the press, and not on the next bar. Then the operator gives the button Start Beat again.
    await setStart(execute, "Cue stack 1", "Bar");
    expectAtOnce(await pressAfterClick(desk, stack, PRESS_AFTER + 5));
    await toggle(stack, false);
    await expectOutput(AGAIN, debugAgain, REST);
    await setStart(execute, "Cue stack 1", "Beat");

    // With the switch off the beats of Audio still drive FX: the Wave goes at the tempo of the kicks.
    await expectWaveAtAudioTempo(desk, PRESS_AFTER + 7);

    // The operator turns the switch to `final` and saves the show. A new engine opens a copy of the file: the output is at rest, and the show file kept the switch and the source.
    if (final) await pressSwitch(desk, execute, true);
    const file = testInfo.outputPath(`${name}-switch.bossylights`);
    await saveAs(page, file);
    const again = testInfo.outputPath(`${name}-switch-reopened.bossylights`);
    copyFileSync(file, again);
    const reopened = await openDesk(page, reopen, again, device.address, output);
    await expect(stack).toHaveAttribute("aria-pressed", "false");
    await expectChoice(tempoControlsOf(execute.page()), "Tempo source", SOURCES, "Audio");
    await expectSwitch(execute, final);

    // The samples come again in the new engine. The press shows the switch: on, the cue stack waits for the next click, off, it starts in the first frame after the press.
    await giveSamples(reopened.engine, clickTrack(), FIRST_SAMPLE_MS);
    await reopened.clock.now();
    const kept = await pressAfterClick(reopened, stack, PRESS_AFTER);
    if (final) {
      expectWaited(kept);
      await recordChase(reopened, stack);
      await expectChaseOnClicks(reopened, stack, true);
      await pressSwitch(reopened, execute, false);
      await expectChaseOnClicks(reopened, stack, false);
    } else expectAtOnce(kept);
    return { rows, at, off: { rows: off.rows, at: off.at } };
  };

  const one = await listen(copyOne, "run-one", true);
  const two = await listen(copyTwo, "run-two", false);
  expect(two.at, "the second run starts the cue stack in the same frame").toBe(one.at);
  expect(two.rows, "the DMX frames of the 2 runs are equal: the same engine times and the same channels").toEqual(one.rows);
  expect(two.off, "with the switch off the DMX frames of the 2 runs are equal too").toEqual(one.off);
});

// BEAT-BPM-RANGE (FR5, DP5, DP9.1, DP11; owner, 2026-12-17 and 2026-12-18, card orch19-b2): Execute has the choice "BPM range" beside the Tempo source: 72 to 144 and 100 to 200 (A 178).
// The BPM range changes only the tempo of the beats of Audio. 72 to 144 is the first value and the analysis of the fork: it gives half of a tempo above 144 BPM.
// The sound break_174 (`e2e/click-track.ts`) has 174 beats a minute, so with 72 to 144 the analysis gives about 87, and with 100 to 200 about 174.
// The beats of Audio drive only FX, so the test reads an FX and no look start, and it does not check where the beat is.
// The FX is a Wave of 1 beat on the Strobe over Red, Green and Blue: it makes one pass on each beat of the clock, and the colour of each frame gives its place in the pass.
// The test gives the samples of break_174 by engine time and counts the passes of the Wave in the beats of the sound: one on each second beat with 72 to 144, and one on each beat with 100 to 200.
// With 72 to 144 the test counts from beat 12 to the end of the sound, and it reads the count at each second beat (AUDIO-TEMPO-DRIFT). The kicks of break_174 are 0.75 and 1.25 beats of 87 BPM apart: a clock that takes 1.25 beats as 1 beat drifts.
// The count at the end is not sufficient: a drift that goes one way and then the other way gives the correct count at the end.
// The operator selects 100 to 200 and saves the show. A new engine opens the file: the choice shows 100 to 200, and the Wave makes the same passes.
// With the source Number, 100 to 200 does not change the tempo 90 that the operator types: the Wave makes one pass on each beat of 90.

/** The choice "BPM range" beside the Tempo source in Execute. 72 to 144 is the first value. */
const RANGES = ["72 to 144", "100 to 200"];
const [START_RANGE, FAST_RANGE] = RANGES;

/** The Strobe at 1/81 to 1/87: Green at 1/82. */
const GREEN = 82;

/** The Wave of 1 beat on the group Side over Red 240, Green 240 and Blue 240, as the 16 bit values of the engine. It is the look 1: the test records no cue stack. */
const PASS_LOOK = 1;
const PASS_SWATCHES = [
  { red: 240 * 257, green: 0, blue: 0 },
  { red: 0, green: 240 * 257, blue: 0 },
  { red: 0, green: 0, blue: 240 * 257 },
];

/** With 100 to 200 the Wave starts on this beat of break_174 (the first beat is 0). The test counts its passes from the beat PASS_FROM for PASS_BEATS beats of the sound. */
const PASS_START = 36;
const PASS_FROM = 38;
const PASS_BEATS = 12;

/** With 72 to 144 the Wave starts on the beat STEADY_START, when the analysis has the tempo of the sound. The test counts its passes from the beat STEADY_FROM to STEADY_TO, the last second beat of the sound. */
const STEADY_START = 10;
const STEADY_FROM = 12;
const STEADY_TO = 84;

/** The tempo that the operator types with the source Number, below 100, and the beats of it in which the test counts the passes. */
const NUMBER_BPM = 90;
const NUMBER_BEATS = 6;

/**
 * The place of the Wave in its pass in the channels of a frame, from 0 to 1: Red to Green in the first third, Green to Blue in the second third, Blue to Red in the last third.
 * Each frame of the Wave is a blend of 2 swatches that are next to each other: the third colour is 0.
 */
function placeOf(channels: number[]): number {
  const [red, green, blue] = [RED, GREEN, BLUE].map((at) => channels[at - 1]);
  expect(Math.abs(red + green + blue - 240), `the Strobe shows a blend of 2 swatches of the Wave: ${red} ${green} ${blue}`).toBeLessThanOrEqual(2);
  if (blue === 0) return green / 240 / 3;
  if (red === 0) return (1 + blue / 240) / 3;
  expect(green, `the Strobe shows a blend of 2 swatches of the Wave: ${red} ${green} ${blue}`).toBe(0);
  return (2 + red / 240) / 3;
}

/** The passes of the Wave from the first to the last of `rows`: the sum of the moves of its place from each frame to the next. A move between 2 frames is less than half a pass. */
function passesOf(rows: Frame[]): number {
  const places = rows.map((row) => placeOf(row.channels));
  return places.slice(1).reduce((sum, place, at) => sum + ((place - places[at] + 1.5) % 1) - 0.5, 0);
}

/**
 * The Wave starts at the engine time `start`, while the output is at rest. The desk has no control that plays a Wave (FX-2D replaces it), so the test starts it through the engine API, as TEMPO-TAP does.
 * The test gives the frames of the output from the engine time `from` to `to`. The debug mode of the output sends the last frame.
 * Then the Wave stops, and the output and the debug mode in the UI go back to rest. The test reads the debug mode in the UI only at rest, as the test of BEAT-CLICK-TRACK does for its Wave.
 */
async function waveFrames(desk: Desk, start: number, from: number, to: number) {
  const { engine, clock, output, debug } = desk;
  await toTime(clock, start);
  expect((await litAt(engine)).lit, "the output before the Wave").toEqual(REST);
  const first = output().length;
  const play = await started(engine, { StartLook: { look: PASS_LOOK } });
  await toTime(clock, to);
  const rows = output().slice(first).filter((frame) => timeOf(frame) >= from && timeOf(frame) <= to);
  expect(rows.length, "the output sent frames of the Wave").toBeGreaterThan(1);
  expect((await litAt(engine)).lit, "the debug mode of the output sends the last frame of the Wave").toEqual(litOf(output().at(-1)!.channels));
  expect(await send(engine, { StopLook: { play } })).toBe("Accepted");
  await clock.advance(await framePeriod(engine));
  await expectOutput(engine, debug, REST);
  return rows;
}

/** The operator presses `range` in the choice "BPM range" in Execute. The choice shows it. */
async function selectRange(desk: Desk, execute: Locator, range: string) {
  expect(await tempoControlsOf(execute.page()).getByRole("radiogroup", { name: "BPM range", exact: true }).count(), "Execute has the choice BPM range").toBe(1);
  await operated(desk, () => choose(tempoControlsOf(execute.page()), "BPM range", range));
  await expectChoice(tempoControlsOf(execute.page()), "BPM range", RANGES, range);
}

/**
 * The test gives the samples of break_174 with the engine time FIRST_SAMPLE_MS for the first sample, starts the Wave on the beat `start` of the sound,
 * and gives the frames of the output from the beat `from` to the beat `to`.
 */
async function framesInBreak(desk: Desk, start: number, from: number, to: number) {
  await giveSamples(desk.engine, breakBeat(), FIRST_SAMPLE_MS);
  await desk.clock.now();
  return waveFrames(desk, breakBeatAt(FIRST_SAMPLE_MS, start), breakBeatAt(FIRST_SAMPLE_MS, from), breakBeatAt(FIRST_SAMPLE_MS, to));
}

/** The passes of the Wave from the beat PASS_FROM of break_174 for PASS_BEATS beats. */
const passesInBreak = async (desk: Desk) => passesOf(await framesInBreak(desk, PASS_START, PASS_FROM, PASS_FROM + PASS_BEATS));

/** The desk that counts the passes of the Wave: the output of OUT-DDP in debug mode at rest, and the Wave of 1 beat on the group Side. It gives the desk, and the address of the output. */
async function passDesk(page: Page, engine: string, clock: Clock, frames: () => Frame[], network: Network): Promise<{ desk: Desk; address: string }> {
  const device = await network.plug("Strip");
  const output = () => frames().filter((frame) => frame.device === device.name);
  await page.goto(`/?engine=ws://${engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  await recordCommands(page);

  // The output of OUT-DDP at 60 frames a second, in debug mode. The output is at rest.
  expect(await send(engine, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: "60" } })).toBe("Accepted");
  const debug = await debugOf(page, device.address);
  await expectOutput(engine, debug, REST);
  const desk: Desk = { page, engine, clock, debug, output };

  // The group Side holds the Strobe. The desk has no control that makes a Wave (FX-2D replaces it), so the test makes the Wave through the engine API, as TEMPO-TAP does.
  await storeGroup(page, "Strobe", SIDE);
  expect(await send(engine, { PutPattern: { look: PASS_LOOK, name: "Side passes", pattern: { Wave: { target: { Group: { group: SIDE } }, period: 1, palette: { Inline: PASS_SWATCHES } } } } })).toBe("Accepted");
  return { desk, address: device.address };
}

test("Execute has the choice BPM range beside the Tempo source, with 72 to 144 at first. With the tempo source Audio and the samples of the sound break_174 by engine time, a Wave of 1 beat makes one pass on each second beat of the sound with 72 to 144, for the whole sound, and one pass on each beat with 100 to 200. The BPM range does not change the tempo that the operator types with the source Number, and the show file keeps it", { tag: ["@BEAT-BPM-RANGE", "@AUDIO-TEMPO-DRIFT", "@EXECUTE-LOOK", "@EXECUTE-FILL"] }, async ({ page, engine, clock, frames, network, reopen }, testInfo) => {
  const { desk, address } = await passDesk(page, engine, clock, frames, network);

  // Execute has the choice BPM range beside the Tempo source. A new desk has 72 to 144 and the source Number.
  await openTempo(page);
  const execute = page.getByRole("region", { name: "Execute", exact: true });
  expect(await tempoControlsOf(execute.page()).getByRole("radiogroup", { name: "BPM range", exact: true }).count(), "Execute has the choice BPM range").toBe(1);
  await expectChoice(tempoControlsOf(execute.page()), "BPM range", RANGES, START_RANGE);
  await expectChoice(tempoControlsOf(execute.page()), "Tempo source", SOURCES, "Number");

  // The operator saves the show with "Save as…". Each run opens its own copy of the file in a new engine.
  const saved = testInfo.outputPath("bpm-range.bossylights");
  await saveAs(page, saved);
  await afterFile(saved, () => readFileSync(saved, "utf8").includes("Side passes")).toBe(true);
  const [copyOne, copyTwo] = ["start-range", "fast-range"].map((name) => {
    const copy = testInfo.outputPath(`${name}.bossylights`);
    copyFileSync(saved, copy);
    return copy;
  });
  await useLayout(page, "Show");

  // With the source Number the BPM range changes no tempo: with 100 to 200 the operator types the tempo 90, and the Wave makes one pass on each beat of 90, not of 180.
  await selectRange(desk, execute, FAST_RANGE);
  const tempo = tempoControlsOf(page).getByRole("spinbutton", { name: "Tempo", exact: true });
  await setField(tempo, NUMBER_BPM);
  await expect(tempo).toHaveValue(String(NUMBER_BPM));
  await afterEngine(async () => (await query(engine)).state.clock.bpm).toBe(NUMBER_BPM);
  const typedFrom = Math.ceil(await clock.now()) + 100;
  const typed = passesOf(await waveFrames(desk, typedFrom, typedFrom, typedFrom + (NUMBER_BEATS * 60_000) / NUMBER_BPM));
  expect(Math.round(typed), `with the source Number and 100 to 200 the Wave makes one pass on each beat of the tempo that the operator typed: ${typed}`).toBe(NUMBER_BEATS);

  // The first run: a new engine opens the first copy. The BPM range is 72 to 144. The operator selects the source Audio. The Wave makes one pass on each second beat of break_174, from the beat STEADY_FROM to the end of the sound.
  const one = await openDesk(page, reopen, copyOne, address, desk.output);
  await expectChoice(tempoControlsOf(execute.page()), "BPM range", RANGES, START_RANGE);
  await selectSource(one, execute, "Audio");
  const steady = await framesInBreak(one, STEADY_START, STEADY_FROM, STEADY_TO);
  const seconds = Array.from({ length: (STEADY_TO - STEADY_FROM) / 2 }, (_, at) => STEADY_FROM + 2 * (at + 1));
  const passes = seconds.map((beat) => passesOf(steady.filter((frame) => timeOf(frame) <= breakBeatAt(FIRST_SAMPLE_MS, beat))));
  expect(passes.map(Math.round), `with 72 to 144 the Wave makes one pass on each second beat of break_174, from beat ${STEADY_FROM} to beat ${STEADY_TO}: ${passes.map((count) => count.toFixed(2)).join(" ")}`).toEqual(seconds.map((_, at) => at + 1));

  // The second run: a new engine opens the second copy. The operator selects the source Audio and the BPM range 100 to 200. The Wave makes one pass on each beat of break_174.
  const two = await openDesk(page, reopen, copyTwo, address, desk.output);
  await expectChoice(tempoControlsOf(execute.page()), "BPM range", RANGES, START_RANGE);
  await selectSource(two, execute, "Audio");
  await selectRange(two, execute, FAST_RANGE);
  const whole = await passesInBreak(two);
  expect(Math.round(whole), `with 100 to 200 the Wave makes one pass on each beat of break_174: ${whole} passes in ${PASS_BEATS} beats`).toBe(PASS_BEATS);

  // The operator saves the show. A new engine opens a copy of the file: it shows the source Audio and the BPM range 100 to 200, and the Wave makes the same passes.
  const fast = testInfo.outputPath("fast-range-saved.bossylights");
  await saveAs(page, fast);
  const again = testInfo.outputPath("fast-range-reopened.bossylights");
  copyFileSync(fast, again);
  const reopened = await openDesk(page, reopen, again, address, desk.output);
  await expectChoice(tempoControlsOf(execute.page()), "Tempo source", SOURCES, "Audio");
  await expectChoice(tempoControlsOf(execute.page()), "BPM range", RANGES, FAST_RANGE);
  const kept = await passesInBreak(reopened);
  expect(Math.round(kept), `the show file keeps 100 to 200: the Wave makes one pass on each beat of break_174 again: ${kept} passes in ${PASS_BEATS} beats`).toBe(Math.round(whole));
});

// AUDIO-INPUT-DEVICE (FR5, DP5, DP9.1, DP11, M27): the operator selects the device that the desk hears in the choice "Audio input" of the controls of the tempo. BlackHole, a loopback driver, is one of the devices.
// No test opens a device: `POST /test/inputs` gives the names of the devices, and `POST /test/samples` with `input` gives the sound of one of them.
// The test counts the passes of the Wave of BEAT-BPM-RANGE before and after each change, in 24 beats of a sound from its beat 20 on, when the analysis has the tempo of the sound.
// A desk that hears no sound has the tempo 124: 17 passes in 24 beats of break_174. With break_174 on the selected device it makes 12, one on each second beat (72 to 144). A desk that hears click_120 in that time makes 17.
// The device leaves: the desk shows "Input lost" and keeps the name, and the Wave goes on at the last tempo. The device comes back with no press, and the Wave makes one pass on each click of click_120.
// The show file keeps the name. A new engine shows it selected, also when it does not find the device.

/** The first option of the choice Audio input. A new desk has it, and opens no device. */
const NO_INPUT = "No input";
const BLACKHOLE = "BlackHole 2ch";
const MIXER = "Mixer";

/** The texts beside the choice Audio input: the desk does not find the selected device, or the device has no sound. */
const INPUT_TEXTS = ["Input lost", "No sound"] as const;

/** The passes are counted from this beat of a sound, for this number of its beats. The Wave starts 2 beats before. */
const HEARD_FROM = 20;
const HEARD_BEATS = 24;

/** The passes in HEARD_BEATS beats of break_174 at 124 BPM, the tempo of a new desk, and with the tempo of break_174. */
const NEW_DESK_PASSES = 17;
const BREAK_PASSES = 12;

/** The list "Audio input" in the controls of the tempo. Its name ends with the device that it shows. A list that is not there fails the test at once. */
async function inputList(page: Page) {
  const list = tempoControlsOf(page).getByRole("combobox", { name: /^Audio input\b/ });
  expect(await list.count(), "the controls of the tempo have the choice Audio input").toBe(1);
  return list;
}

/** Checks that the choice Audio input shows `picked`, and that `text` is the only text about the input that shows, or none. A text that only keeps its room does not show. */
async function expectInput(page: Page, picked: string, text?: (typeof INPUT_TEXTS)[number]) {
  await expect(await inputList(page)).toHaveAccessibleName(`Audio input ${picked}`);
  for (const each of INPUT_TEXTS) await expect(tempoControlsOf(page).getByText(each, { exact: true }).filter({ visible: true }), `"${each}" shows: ${each === text}`).toHaveCount(each === text ? 1 : 0);
}

/** The operator opens the choice Audio input, reads the devices `devices` in it after "No input", and picks `picked`. With no `picked` the operator closes the list. */
async function pickInput(desk: Desk, devices: string[], picked?: string) {
  const list = await inputList(desk.page);
  const options = tempoControlsOf(desk.page).getByRole("option");
  await operated(desk, async () => {
    await list.click();
    await expect(options).toHaveText([NO_INPUT, ...devices]);
    await (picked === undefined ? list : options.filter({ hasText: picked })).click();
    await expect(options).toHaveCount(0);
  });
}

/** The passes of the Wave from the beat HEARD_FROM for HEARD_BEATS beats. `beatAt` gives the engine time of each beat. */
const passesHeard = async (desk: Desk, beatAt: (beat: number) => number) => passesOf(await waveFrames(desk, beatAt(HEARD_FROM - 2), beatAt(HEARD_FROM), beatAt(HEARD_FROM + HEARD_BEATS)));

/** Gives `bytes` as the sound of the device `name` of `devices`. The first sample comes FIRST_SAMPLE_MS after now. It gives the engine time of that sample. */
async function soundOn({ engine, clock }: Desk, devices: string[], name: string, bytes: Uint8Array<ArrayBuffer>) {
  const first = (await clock.now()) + FIRST_SAMPLE_MS;
  await giveSamples(engine, bytes, first, devices.indexOf(name) + 1);
  return first;
}

test("The operator selects the device that the desk hears in the choice Audio input. A new desk has No input. A Wave of 1 beat follows the sound of the selected device and of no other device, and the desk shows No sound while the device is silent. When the device leaves, the desk shows Input lost, keeps the name and goes on at the last tempo. When the device comes back, the Wave follows its sound again with no press. The show file keeps the device", { tag: ["@AUDIO-INPUT-DEVICE"] }, async ({ page, engine, clock, frames, network, reopen }, testInfo) => {
  test.slow();
  const { desk, address } = await passDesk(page, engine, clock, frames, network);
  await openTempo(page);
  const execute = page.getByRole("region", { name: "Execute", exact: true });

  // A new desk has "No input" and shows no text about it. The operator selects BlackHole. It is silent, also while the Tempo source is not Audio.
  await expectInput(page, NO_INPUT);
  const both = [BLACKHOLE, MIXER];
  await listInputs(engine, clock, both);
  await expectInput(page, NO_INPUT);
  await pickInput(desk, both, BLACKHOLE);
  await expectInput(page, BLACKHOLE, "No sound");
  await selectSource(desk, execute, "Audio");

  // The desk does not hear break_174 on the Mixer: the Wave stays at the tempo of the new desk, and BlackHole stays silent.
  const other = await soundOn(desk, both, MIXER, breakBeat());
  const unheard = await passesHeard(desk, (beat) => breakBeatAt(other, beat));
  expect(Math.round(unheard), `break_174 on the Mixer does not change the tempo of the Wave: ${unheard}`).toBe(NEW_DESK_PASSES);
  await expectInput(page, BLACKHOLE, "No sound");

  // The desk hears break_174 on BlackHole: the Wave makes one pass on each second beat of it.
  const heard = await soundOn(desk, both, BLACKHOLE, breakBeat());
  const before = await passesHeard(desk, (beat) => breakBeatAt(heard, beat));
  expect(Math.round(before), `the Wave makes one pass on each second beat of break_174 on BlackHole: ${before}`).toBe(BREAK_PASSES);
  await expectInput(page, BLACKHOLE);

  // BlackHole leaves before the first sample of click_120 on it. The choice keeps the name, and the Wave goes on at the tempo of break_174.
  const lost = await soundOn(desk, both, BLACKHOLE, clickTrack());
  await listInputs(engine, clock, [MIXER]);
  await expectInput(page, BLACKHOLE, "Input lost");
  await pickInput(desk, [MIXER, BLACKHOLE]);
  const after = await passesHeard(desk, (beat) => breakBeatAt(lost, beat));
  expect(Math.round(after), `without BlackHole the Wave goes on at the last tempo: ${after}`).toBe(BREAK_PASSES);
  await expectInput(page, BLACKHOLE, "Input lost");

  // BlackHole comes back at another place in the list. It is silent: its sound of before does not go on. Then the Wave makes one pass on each click of the new sound.
  const back = [MIXER, BLACKHOLE];
  await listInputs(engine, clock, back);
  await expectInput(page, BLACKHOLE, "No sound");
  const again = await soundOn(desk, back, BLACKHOLE, clickTrack());
  const returned = await passesHeard(desk, (beat) => clickAt(again, beat));
  expect(Math.round(returned), `the Wave makes one pass on each click of click_120 on BlackHole: ${returned}`).toBe(HEARD_BEATS);
  await expectInput(page, BLACKHOLE);

  // The operator saves the show. A new engine that finds no device opens a copy of the file: BlackHole is selected and lost. The engine finds it, and the operator selects No input: the desk shows no text about it.
  const saved = testInfo.outputPath("audio-input.bossylights");
  await saveAs(page, saved);
  const copy = testInfo.outputPath("audio-input-reopened.bossylights");
  copyFileSync(saved, copy);
  const reopened = await openDesk(page, reopen, copy, address, desk.output);
  await expectInput(page, BLACKHOLE, "Input lost");
  await listInputs(reopened.engine, reopened.clock, both);
  await expectInput(page, BLACKHOLE, "No sound");
  await pickInput(reopened, both, NO_INPUT);
  await expectInput(page, NO_INPUT);
});

/** One frame of the output at 60 frames a second, in ms. */
const FRAME_MS = 1000 / 60;

/** The grid of the engine at the engine time `t` of a frame: the beat count and the tempo in beats a minute. */
type Beats = { t: number; beat: number; bpm: number };

/** The operator presses Tap. While the source is VirtualDJ the clock drops the tap, but the command runs 1 engine frame at the engine time now: a wake. It gives the grid at that frame. */
async function tapped(desk: Desk, tap: Locator): Promise<Beats> {
  expect(await operated(desk, () => tap.click()), "a press on Tap sends one tap").toEqual(["TapTempo"]);
  const t = await desk.clock.now();
  const { beat, bpm } = (await query(desk.engine)).state.clock;
  return { t, beat, bpm };
}

/** The engine time of the next beat of the grid `now`, after the time `now.t`. */
const nextBeat = (now: Beats) => now.t + ((Math.floor(now.beat) + 1 - now.beat) * 60_000) / now.bpm;

/** Checks the grid `now` after a press: the tempo is `bpm` beats a minute, and the grid has a beat at the engine time `time`. */
function expectBeatAt(now: Beats, time: number, bpm: number) {
  expect(now.bpm, `the tempo is ${bpm} beats a minute`).toBeCloseTo(bpm, 2);
  const beat = now.beat - ((now.t - time) * bpm) / 60_000;
  expect(Math.abs(beat - Math.round(beat)), `the grid has a beat at ${time} ms`).toBeLessThanOrEqual(1e-5);
}

/**
 * The output sends `from` from its frame `first` on, until a cue stack starts in the first frame at or after an engine time from `earliest` to `latest`. 40 ms before `earliest` the output
 * still sends `from`, and 60 ms after `latest` it sends `to`. The first frame that is not `from` sends `to` in all channels, and each frame after it too. This frame is not before `earliest`,
 * and it is not later than the first frame at or after `latest`. It gives the count of the frames of the output until now, for the next check.
 */
async function expectStartIn(desk: Desk, first: number, earliest: number, latest: number, from: Lit, to: Lit) {
  await toTime(desk.clock, earliest - 40);
  expect((await litAt(desk.engine)).lit, "the output 40 ms before the beat").toEqual(from);
  await toTime(desk.clock, latest + 60);
  expect((await litAt(desk.engine)).lit, "the output after the beat").toEqual(to);
  const rows = desk.output().slice(first).map((frame) => ({ t: timeOf(frame), lit: litOf(frame.channels) }));
  const at = rows.findIndex((row) => !isDeepStrictEqual(row.lit, from));
  expect(at, "the output waited for the beat").toBeGreaterThan(0);
  expect(rows.slice(at).every((row) => isDeepStrictEqual(row.lit, to)), `the first frame that is not ${JSON.stringify(from)} and each frame after it send ${JSON.stringify(to)}`).toBe(true);
  expect(rows[at].t, "the first frame of the cue stack is not before the beat").toBeGreaterThanOrEqual(earliest - 0.01);
  expect(rows[at].t - latest, "the first frame of the cue stack is on the beat, or in the frame after").toBeLessThan(FRAME_MS + 0.01);
  return desk.output().length;
}

/**
 * The 2 changes in the recording of VirtualDJ. `line` is the line of the beat with `change`, and `pos` is its place in the song. `songLine` is the line of the tempo of the song before it.
 * `bpm` is the tempo of the beats after the change, and `bar` is the pos of the next first beat of a bar: the next multiple of 4.
 * `atOnce`: the next beat of the grid before the change comes more than 1 frame after the beat with `change`, so the DMX frame in which the cue stack starts shows that the grid moved at once.
 */
type Change = { what: string; line: number; pos: number; songLine: number; bpm: number; bar: number; atOnce: boolean };

const CHANGES: Change[] = [
  { what: "the change of track", line: 165, pos: 1, songLine: 163, bpm: 126, bar: 4, atOnce: false },
  { what: "the change of tempo", line: 324, pos: 54, songLine: 322, bpm: 135.84, bar: 56, atOnce: true },
];

/** The time of 1 beat at the tempo `bpm`, in ms. */
const beatOf = (bpm: number) => 60_000 / bpm;

/** The 2 tempos of the beats of VirtualDJ for the chase in beats. The first beat with the second tempo has `change` and comes 0.7 beat after the beat before it. The engine gets 8 beats with each tempo. */
const [BEFORE_BPM, AFTER_BPM] = [126, 135.84];
const CHANGE_AFTER = 0.7;
const BEATS_EACH = 8;
/** The time between the 2 taps of the operator, without the frame of the first tap, in ms. */
const TAP_GAP_MS = 400;
/** The beats after the second tap for which the chase runs. */
const TAPPED_BEATS = 4;
/** The most that 1/27 can change between 2 frames, a quarter of the change from Cue 1 to Cue 2: a Fade in of half a beat gives smaller steps, and a jump gives a larger one. */
const MOST_STEP = 32;

/**
 * CHASE-BEATS: the engine time of each new cue of Cue stack 1 in `rows`, frames of the output one after the other. Each cue has a Fade in and a Hold, so a new cue starts at the first frame in which 1/27 changes
 * after it stayed the same. No value jumps: each step between 2 frames is a step of a Fade in.
 */
function newCuesIn(rows: Frame[]): number[] {
  const values = rows.map((frame) => frame.channels[UV - 1]);
  const largest = Math.max(...values.slice(1).map((value, at) => Math.abs(value - values[at])));
  expect(largest, `no step of 1/27 between 2 frames is a jump: ${values}`).toBeLessThanOrEqual(MOST_STEP);
  return rows.filter((_, at) => at > 1 && values[at] !== values[at - 1] && values[at - 1] === values[at - 2]).map(timeOf);
}

/** Checks that a new cue which starts in the frame at `cue` is on the beat at `beat`: it is not before it, and it is in 35 ms of it. */
function expectOnBeat(cue: number, beat: number, what: string) {
  expect(cue, `${what} is not before its beat`).toBeGreaterThanOrEqual(beat - 0.01);
  expect(cue - beat, `${what} is on its beat`).toBeLessThanOrEqual(LOCKED_MS);
}

/** The song message of OS2L with the tempo `bpm` of the song: `{"evt":"song","bpm":125.996948}`. The recording has none (VDJ-OS2L-LINK). */
const songMessage = (bpm: number) => JSON.stringify({ evt: "song", bpm });

test("With the tempo source VirtualDJ and the OS2L bytes of the recording by engine time, the tempo of the song is the tempo of the clock before the first beat, the beat messages give the grid and the tempo, and a button with Start Beat starts in the DMX frame on the next beat and with Start Bar on the next bar, at the change of track and at the change of tempo. A chase with the Time unit Beats gives 1 new cue on each beat of VirtualDJ, also after a change of tempo, and on each beat after 2 taps, and no value jumps. The Beat marks show each beat of VirtualDJ, the first mark lights with the DMX values of Start Bar, and the desk says No beat while VirtualDJ sends no beat", { tag: ["@VDJ-OS2L-LINK", "@VDJ-LINK-LATENCY", "@EXECUTE-LOOK", "@EXECUTE-FILL", "@TEMPO-LIVE", "@CHASE-BEATS", "@BEAT-MARKS"] }, async ({ page, engine, clock, frames, network }) => {
  const device = await network.plug("Strip");
  const output = () => frames().filter((frame) => frame.device === device.name);
  await page.goto(`/?engine=ws://${engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  await recordCommands(page);

  // The output of OUT-DDP at 60 frames a second, in debug mode. The output is at rest.
  expect(await send(engine, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: "60" } })).toBe("Accepted");
  const debug = await debugOf(page, device.address);
  await expectOutput(engine, debug, REST);
  const desk: Desk = { page, engine, clock, debug, output };

  // Record the UV wash at full: Cue stack 1 runs. Press its button to stop it.
  const execute = page.getByRole("region", { name: "Execute", exact: true });
  await recordCue(page, engine, debug, "UV wash", 100, UV_FULL);
  const stack = execute.getByRole("button", { name: named("Cue stack 1") });
  await toggle(stack, false);
  await expectOutput(engine, debug, REST);

  // BEAT-MARKS: the operator puts a Tap in a cell. Its marks show the same beats as the marks of the controls of the tempo.
  await putTapTempo(page, ...TAP_CELL);

  // The operator selects Number and types the tempo 60. Then the operator selects VirtualDJ. VirtualDJ sent nothing yet, so the tempo stays 60.
  await openTempo(page);
  const tempo = tempoControlsOf(page).getByRole("spinbutton", { name: "Tempo", exact: true });
  const tap = tempoControlsOf(page).getByRole("button", { name: "Tap", exact: true });
  await setField(tempo, 60);
  await expect(tempo).toHaveValue("60");
  await afterEngine(async () => (await query(engine)).state.clock.bpm).toBe(60);
  await selectSource(desk, execute, "VirtualDJ");
  expect((await tapped(desk, tap)).bpm, "VirtualDJ sent nothing yet: the tempo stays 60").toBeCloseTo(60, 6);
  await expectSilent(page, true);

  // VDJ-LINK-LATENCY: VirtualDJ sent nothing yet, so the link has no latency and no work to report and has refused nothing, and Execute shows no Load although the Tempo source is VirtualDJ.
  expect(await linkCounts(engine, "before the first message"), "the link has reported nothing before the first message").toEqual({ latency: null, work: null, refused: 0 });
  await afterEngine(() => loadOf(execute).count(), { message: "Execute shows no Load before the first message of VirtualDJ" }).toBe(0);

  // The recording of the real VirtualDJ: 493 lines, 164 beat messages with their bpm, pos and change, and the others are `subscribed` messages that the decoder skips.
  // The tempo of the song is the get_bpm value of the master deck: deck 1 at the start, deck 2 from the change of track on, and the new value of deck 2 at the change of tempo.
  const { beats, tempos } = readRecording();
  const lines = readBytes();
  expect(lines).toHaveLength(493);
  expect(beats).toHaveLength(164);
  // The decoder reads 518 messages in the 493 lines: the 164 beat messages and 354 `subscribed` messages (VDJ-LINK-LATENCY).
  const messages = lines.reduce((count, { bytes }) => count + bytes.trim().split("\n").length, 0);
  expect(messages).toBe(518);
  expect(tempos.map(({ line, deck, bpm }) => [line, deck, bpm])).toEqual([[1, "1", 125.996948], [163, "2", 125.996948], [322, "2", 135.837051], [493, "2", 102.091019]]);
  expect(beats.filter(({ change }) => change).map(({ line, pos, bpm }) => [line, pos, bpm])).toEqual([[3, 0, 126], [165, 1, 126], [324, 54, 135.84]]);
  expect(beats[1].time - beats[0].time).toBe(470);

  // VirtualDJ sends the recording from now on: the first line comes 500 ms after now. The bytes of each line come at the time of the line. The song message with the tempo of the master deck comes after the bytes of its line.
  // The route runs no engine frame: the frame count and the clock stay. The engine gives the bytes to the decoder at a wake, and not before.
  const shift = (await clock.now()) + 500 - tempos[0].time;
  const songAt = new Map(tempos.map(({ line, bpm }) => [line, bpm]));
  const before = (await query(engine)).state;
  for (const { line, time, bytes } of lines) await giveOs2l(engine, songAt.has(line) ? `${bytes}\n${songMessage(songAt.get(line)!)}` : bytes, time + shift);
  // After the recording come 3 beat messages of stock VirtualDJ, which has no bpm and no pos in them: with change, with no change 500 ms later, and with change 900 ms after that.
  const stockAt = shift + Math.max(beats.at(-1)!.time, tempos.at(-1)!.time) + 3000;
  const stock = [{ at: 0, bytes: '{"evt":"beat","change":true}' }, { at: 500, bytes: '{"evt":"beat"}' }, { at: 1400, bytes: '{"evt":"beat","change":true}' }];
  for (const { at, bytes } of stock) await giveOs2l(engine, bytes, stockAt + at);
  const after = (await query(engine)).state;
  expect(after.frame, "the route runs no engine frame").toBe(before.frame);
  expect(after.clock, "the clock applies a beat at a wake, and not before").toEqual(before.clock);
  const vdj = beats.map((beat) => ({ ...beat, time: beat.time + shift }));
  const songs = tempos.map((song) => ({ ...song, time: song.time + shift }));

  // Before the first beat the tempo of the song is the tempo of the clock: 125.996948 beats a minute, and not 60.
  await toTime(clock, songs[0].time + 20);
  expect((await tapped(desk, tap)).bpm, "the tempo of the first song message is the tempo of the clock").toBeCloseTo(tempos[0].bpm, 2);
  // A song message is no beat.
  await expectSilent(page, true);

  // The first beat has change and bpm 126: the grid has a beat at its stamp at once, and the tempo is 126. The second beat comes 470 ms later, which is 127.66 beats a minute:
  // the tempo stays the bpm of the beat, 126.
  await toTime(clock, vdj[0].time + 35);
  expectBeatAt(await tapped(desk, tap), vdj[0].time, 126);
  await expectSilent(page, false);
  await expectMark(page, 1, "the pos 0 of VirtualDJ is the first beat of a bar");
  await toTime(clock, vdj[1].time + 35);
  expect((await tapped(desk, tap)).bpm, "the tempo is the bpm of the beat, and not the time between the beats").toBeCloseTo(126, 2);
  await expectMark(page, 2, "the pos 1 of VirtualDJ lights the second mark");
  for (const { time, pos } of vdj.slice(2, 5)) {
    await toTime(clock, time + 35);
    await expectMark(page, (pos % 4) + 1, `the pos ${pos} of VirtualDJ lights its mark`);
  }

  for (const row of CHANGES) {
    const at = vdj.findIndex(({ line }) => line === row.line);
    const change = vdj[at];
    const bar = vdj.slice(at).find(({ pos }) => pos % 4 === 0)!;
    const beforeBar = vdj[vdj.indexOf(bar) - 1];
    const song = songs.find(({ line }) => line === row.songLine)!;
    expect([change.change, change.pos, change.bpm, bar.pos, beforeBar.pos], `${row.what} in the recording`).toEqual([true, row.pos, row.bpm, row.bar, row.bar - 1]);
    expect(song.time, `${row.what}: the song message comes after the beat before the change, and before the beat with change`).toBeGreaterThan(vdj[at - 1].time);
    expect(song.time).toBeLessThan(change.time - 100);

    // START BEAT: the operator gives the button Start Beat and presses it after the song message, before the beat with change. The song message after 2 beats changes nothing: the tempo stays 126.
    // The cue stack starts in the first frame on the next beat of the grid: the beat of the grid before the change, or the beat with change if it comes first. Then the grid has a beat at the stamp of the beat with change, and the tempo is its bpm.
    await setStart(execute, "Cue stack 1", "Beat");
    await toTime(clock, song.time + 20);
    const pressed = output().length;
    await operated(desk, () => stack.click());
    const old = { t: await clock.now(), ...(await query(engine)).state.clock };
    expect(old.bpm, `${row.what}: the song message after 2 beats changes nothing`).toBeCloseTo(126, 2);
    const next = nextBeat(old);
    expect(change.time - next, `${row.what}: the next beat of the grid is not more than 35 ms before the beat with change`).toBeLessThanOrEqual(LOCKED_MS);
    if (row.atOnce) expect(next - change.time, `${row.what}: the next beat of the grid before the change comes more than 1 frame after the beat with change`).toBeGreaterThan(FRAME_MS);
    const onBeat = Math.min(next, change.time);
    await expectStartIn(desk, pressed, onBeat, onBeat, REST, UV_FULL);
    expectBeatAt(await tapped(desk, tap), change.time, row.bpm);
    await expect(stack).toHaveAttribute("aria-pressed", "true");
    await expectLit(debug, UV_FULL);
    await toggle(stack, false);
    await expectOutput(engine, debug, REST);

    // START BAR: the operator gives the button Start Bar and presses it after the beat with change. On the beat before the bar the cue stack does not start: its pos is not a multiple of 4.
    // After it the tempo is the bpm of the beats, and a beat of the grid is in 35 ms of the beat at the next multiple of 4. The cue stack starts in the first frame on this beat of the grid, or on the beat of VirtualDJ if it comes first.
    await setStart(execute, "Cue stack 1", "Bar");
    const barPressed = output().length;
    await operated(desk, () => stack.click());
    await toTime(clock, beforeBar.time + 60);
    const onBefore = await tapped(desk, tap);
    expect((await litAt(engine)).lit, `${row.what}: pos ${beforeBar.pos} is not the first beat of a bar`).toEqual(REST);
    await expectMark(page, 4, `${row.what}: pos ${beforeBar.pos} lights the last mark, and the output is at rest`);
    expect(onBefore.bpm, `${row.what}: the tempo is the bpm of the beats`).toBeCloseTo(row.bpm, 2);
    const crossing = nextBeat(onBefore);
    expect(Math.abs(crossing - bar.time), `${row.what}: a beat of the grid is in 35 ms of pos ${bar.pos}`).toBeLessThanOrEqual(LOCKED_MS);
    await expectStartIn(desk, barPressed, Math.min(crossing, bar.time), Math.max(crossing, bar.time), REST, UV_FULL);
    await expectMark(page, 1, `${row.what}: the first mark lights with the DMX values of the cue stack`);
    await expect(stack).toHaveAttribute("aria-pressed", "true");
    await expectLit(debug, UV_FULL);
    await toggle(stack, false);
    await expectOutput(engine, debug, REST);
  }

  // The last song message, with 102.091019 when deck 2 stops, has no beat after it. It comes after 2 beats, so the tempo stays the bpm of the last beats: 135.84.
  await toTime(clock, songs.at(-1)!.time + 100);
  expect((await tapped(desk, tap)).bpm, "the last song message changes nothing").toBeCloseTo(135.84, 2);
  await expectSilent(page, false);
  // The beats of the recording stop. More than 2 s after the last one the desk says "No beat".
  await toTime(clock, vdj.at(-1)!.time + 2500);
  await expectSilent(page, true);

  // A beat message with no bpm: the grid has a beat at its stamp. The first one comes more than 2 s after the last beat, so the tempo stays 135.84. The second has no change and comes 500 ms after the first:
  // the tempo is the time between them as 1 beat, 120. The third has change and comes 900 ms after the second: it does not take the time from the beat before, so the tempo stays 120 and is not 66.67.
  await toTime(clock, stockAt + 35);
  expectBeatAt(await tapped(desk, tap), stockAt, 135.84);
  await expectSilent(page, false);
  await toTime(clock, stockAt + 500 + 35);
  expectBeatAt(await tapped(desk, tap), stockAt + 500, 120);
  await toTime(clock, stockAt + 1400 + 35);
  expectBeatAt(await tapped(desk, tap), stockAt + 1400, 120);

  // VDJ-LINK-LATENCY: each message with a beat or a tempo reached an engine frame: the 164 beat messages of the recording, the 4 song messages and the 3 stock beat messages. A `subscribed` message gives none.
  // The decoder read each of the 518 + 4 + 3 messages to its end. The picture, the request Load and GET /load give these counts, no message was broken, and Execute shows the count of the latency.
  const counted = { latency: beats.length + tempos.length + stock.length, work: messages + tempos.length + stock.length, refused: 0 };
  expect(await linkCounts(engine, "after the recording"), "the link counts each message with a beat or a tempo, and each message that the decoder read").toEqual(counted);
  await afterEngine(() => loadOf(execute).count(), { message: "Execute shows one Load while the Tempo source is VirtualDJ and the link has a latency" }).toBe(1);
  await afterEngine(() => shownLink(execute), { message: "the line Load of Execute shows the count of the latency of the link" }).toBe(counted.latency);

  // 2 broken messages, which the grammar of JSON stops: after the value "beat" comes a string, and after the key "bpm" comes no value. The decoder refuses them, and they give no beat and no tempo:
  // `refused` counts both, and the other counts and the line stay. The next frames run after the 2 messages arrive.
  const brokenAt = stockAt + 1400 + 35 + 100;
  const broken = ['{"evt":"beat" "pos":1}\n', '{"evt":"song","bpm":}\n'];
  for (const [at, bytes] of broken.entries()) await giveOs2l(engine, bytes, brokenAt + at * 50);
  await toTime(clock, brokenAt + 200);
  const refused = { ...counted, refused: broken.length };
  expect(await linkCounts(engine, "after the broken messages"), "the link counts each broken message as refused and no other count changes").toEqual(refused);
  await afterEngine(() => shownLink(execute), { message: "a refused message adds nothing to the count of the line Load" }).toBe(counted.latency);

  // Execute shows the line Load only while the Tempo source is VirtualDJ. With Number or Audio selected the engine still reports the link, and the line is not there. VirtualDJ shows it again with the same count.
  for (const other of ["Number", "Audio"] as const) {
    await selectSource(desk, execute, other);
    await afterEngine(() => loadOf(execute).count(), { message: `Execute shows no Load while the Tempo source is ${other}` }).toBe(0);
    // Number needs no beat, and Tap sets it. Audio hears no sound here.
    await expectSilent(page, other === "Audio", other === "Audio");
    expect(await linkCounts(engine, `with the Tempo source ${other}`), `the link keeps its counts with the Tempo source ${other}`).toEqual(refused);
  }
  await selectSource(desk, execute, "VirtualDJ");
  await afterEngine(() => shownLink(execute), { message: "Execute shows the line Load again when VirtualDJ is selected again" }).toBe(counted.latency);

  // CHASE-BEATS: the operator records Cue 2 of Cue stack 1, the UV wash at 50%. In the options the operator selects Beats and Start Beat, and types the Fade in 0.5 and the Hold 0.5 for each cue: each cue takes 1 beat.
  await recordCue2(page, "UV wash", 50, 1);
  await inOptions(page, 1, async (options) => {
    await countBeats(options);
    for (const n of [1, 2])
      for (const label of ["Fade in", "Hold"]) {
        const field = options.getByRole("group", { name: `Cue ${n}`, exact: true }).getByLabel(label, { exact: true });
        await setField(field, 0.5);
        await expect(field).toHaveValue("0.5");
      }
    await choose(options, "Start", "Beat");
    await expectChoice(options, "Start", STARTS, "Beat");
  });
  await expectOutput(engine, debug, REST);

  // VirtualDJ sends 8 beats at 126, then a beat with `change` and 135.84 that comes 0.7 beat after the last one, and 7 more at 135.84. The operator presses the button 35 ms after the first beat: Cue 1 starts on the second.
  const begins = (await clock.now()) + 500;
  const changes = begins + (BEATS_EACH - 1 + CHANGE_AFTER) * beatOf(BEFORE_BPM);
  const played = Array.from({ length: 2 * BEATS_EACH }, (_, pos) => {
    const later = pos - BEATS_EACH;
    return later < 0 ? { time: begins + pos * beatOf(BEFORE_BPM), pos, bpm: BEFORE_BPM, change: false } : { time: changes + later * beatOf(AFTER_BPM), pos, bpm: AFTER_BPM, change: later === 0 };
  });
  for (const { time, ...beat } of played) await giveOs2l(engine, JSON.stringify({ evt: "beat", ...beat }), time);
  await toTime(clock, begins + 35);
  const chase = output().length;
  await operated(desk, () => stack.click());
  await toTime(clock, played.at(-1)!.time + LOCKED_MS + FRAME_MS);

  // Each beat after the press starts 1 new cue. At the beat with `change` the chase is 0.3 beat behind: it goes faster until the next beat, so the new cue comes less than half a beat after it. Each other cue is on its beat.
  const cues = newCuesIn(output().slice(chase));
  const beatsAfter = played.slice(1);
  expect(cues, "each beat of VirtualDJ after the press gives 1 new cue").toHaveLength(beatsAfter.length);
  for (const [n, { time, pos, change }] of beatsAfter.entries()) {
    if (!change) expectOnBeat(cues[n], time, `the new cue of the beat ${pos}`);
    else {
      expect(cues[n], "the new cue of the beat with change is not before it").toBeGreaterThanOrEqual(time - 0.01);
      expect(cues[n] - time, "the new cue of the beat with change comes less than half a beat after it").toBeLessThan(beatOf(AFTER_BPM) / 2);
    }
  }

  // The operator selects Number and taps in the middle of a Fade in, a quarter beat after a beat, and taps again. The tempo is the time between the 2 taps, and from the second tap on each beat of it starts 1 new cue.
  // The cue that is on its way at the first tap comes first: it goes to the beat of the taps.
  await selectSource(desk, execute, "Number");
  const passed = Math.ceil(((await clock.now()) - played.at(-1)!.time) / beatOf(AFTER_BPM));
  await toTime(clock, played.at(-1)!.time + (passed + 0.25) * beatOf(AFTER_BPM));
  const taps = output().length;
  const firstTap = await clock.now();
  await tapped(desk, tap);
  await clock.advance(TAP_GAP_MS);
  const secondTap = await clock.now();
  await tapped(desk, tap);
  const period = secondTap - firstTap;
  await toTime(clock, secondTap + TAPPED_BEATS * period + LOCKED_MS + FRAME_MS);
  const [, ...onTaps] = newCuesIn(output().slice(taps));
  expect(onTaps, "each beat after the second tap gives 1 new cue").toHaveLength(TAPPED_BEATS);
  for (const [n, cue] of onTaps.entries()) expectOnBeat(cue, secondTap + (n + 1) * period, `the new cue of the beat ${n + 1} after the second tap`);
  await toggle(stack, false);
  await expectOutput(engine, debug, REST);

  // The operator selects Playback Fader. The Start stays Beat. The operator raises the fader a quarter beat after a beat of the taps: the chase starts at once, and from the next beat on each beat starts 1 new cue.
  await inOptions(page, 1, async (options) => {
    await choose(options, "Playback", "Fader");
    await expectChoice(options, "Playback", ["Button", "Fader"], "Fader");
    await expectChoice(options, "Start", STARTS, "Beat");
  });
  const fader = execute.getByRole("slider", { name: "Cue stack 1", exact: true });
  const raisedAfter = Math.ceil(((await clock.now()) - secondTap) / period);
  await toTime(clock, secondTap + (raisedAfter + 0.25) * period);
  const raised = output().length - 2;
  await operated(desk, () => fader.press("End"));
  await toTime(clock, secondTap + (raisedAfter + TAPPED_BEATS) * period + LOCKED_MS + FRAME_MS);
  const [atOnce, ...onBeats] = newCuesIn(output().slice(raised));
  expect(atOnce, "the chase starts at once with its fader").toBeLessThan(secondTap + (raisedAfter + 0.5) * period);
  for (const [n, cue] of onBeats.entries()) expectOnBeat(cue, secondTap + (raisedAfter + n + 1) * period, `the new cue of the beat ${n + 1} after the fader`);
  expect(onBeats, "each beat after the start with the fader gives 1 new cue").toHaveLength(TAPPED_BEATS);
  await operated(desk, () => fader.press("Home"));
  await expectOutput(engine, debug, REST);
});

/** The part Decks of the Song list (VDJ-DECKS). */
const decksOf = (page: Page) => page.getByRole("region", { name: "Song list", exact: true }).getByRole("region", { name: "Decks", exact: true });
const reportPeriodOf = (page: Page) => decksOf(page).getByRole("spinbutton", { name: "Report period", exact: true });
const NOT_CONNECTED = "VirtualDJ is not connected";
const NO_DECK = "VirtualDJ is connected and sent no deck";

/** The texts of a deck of which it shows some: what it does, and whether it is the master deck. */
const DECK_STATES = ["Plays", "Stopped", "No song", "Master deck"];

/** The operator opens the layout Song, which has the part Decks. */
async function openDecks(page: Page) {
  await showLayout(page, "Song");
  expect(await decksOf(page).count(), "the Song list has the part Decks").toBe(1);
}

/** Decks has one line for each entry of `decks`, in this order, and says `says` when it has no line. The line of a deck shows its name and each text of its entry, and no other text of DECK_STATES. */
async function expectDecks(page: Page, decks: string[][], says?: string) {
  const lines = decksOf(page).getByRole("group", { name: /^Deck \d+$/ });
  await expect(lines, "one line for each deck of VirtualDJ").toHaveCount(decks.length);
  for (const text of [NOT_CONNECTED, NO_DECK]) await expect(decksOf(page).getByText(text, { exact: true }), text).toHaveCount(text === says ? 1 : 0);
  for (const [at, texts] of decks.entries()) {
    const line = decksOf(page).getByRole("group", { name: `Deck ${at + 1}`, exact: true });
    for (const text of [`Deck ${at + 1}`, ...texts]) await expect(line.getByText(text, { exact: true }), `Deck ${at + 1} shows ${text}`).toBeVisible();
    for (const text of DECK_STATES.filter((state) => !texts.includes(state))) await expect(line.getByText(text, { exact: true }), `Deck ${at + 1} does not show ${text}`).toHaveCount(0);
  }
}

/** The meter Crossfader is at `percent`, and the operator reads it. */
async function expectCrossfader(page: Page, percent: number) {
  await expect(decksOf(page).getByRole("meter", { name: "Crossfader", exact: true })).toHaveAttribute("aria-valuenow", String(percent));
  await expect(decksOf(page).getByText(`${percent} %`, { exact: true })).toBeVisible();
}

test("The Song list shows one line for each deck of VirtualDJ, from the OS2L bytes of the recording by engine time: the title, the artist, Plays or Stopped, the BPM, the position that grows, and the Master deck, with the crossfader at both ends. The lines follow the change of track and the change of tempo, a deck above the number of decks has no line, and an ejected deck keeps the values of its last song. With no connection the desk says so. The DMX values stay the same. The Report period is saved with the show and opens again", { tag: ["@VDJ-DECKS"] }, async ({ page, engine, clock, frames, network, reopen }, testInfo) => {
  const device = await network.plug("Strip");
  const output = () => frames().filter((frame) => frame.device === device.name);
  await page.goto(`/?engine=ws://${engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  await recordCommands(page);
  expect(await send(engine, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: "60" } })).toBe("Accepted");
  const debug = await debugOf(page, device.address);

  // The operator sets the UV wash to full. The decks change no light.
  await useLayout(page, "Programmer");
  await toggle(programmerOf(page).getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: "UV wash", exact: true }), true);
  await intensityTo(page, 100);
  await expectOutput(engine, debug, UV_FULL);
  const lightsStay = (when: string) => afterEngine(() => litAt(engine), { message: `the DMX values stay ${when}` }).toEqual({ first: 1, full: true, lit: UV_FULL });

  // VirtualDJ is not connected.
  await openDecks(page);
  await expectDecks(page, [], NOT_CONNECTED);
  await expect(reportPeriodOf(page)).toHaveValue("10");
  await expect(reportPeriodOf(page)).toHaveAttribute("min", "1");
  await expect(reportPeriodOf(page)).toHaveAttribute("max", "1000");

  // The reports that the recording does not have, by the line that they come with. VirtualDJ has 2 decks. The eject of deck 1 takes 2 reads: the path and the title go first, then the deck says that it is empty.
  const lines = readBytes();
  const LONG_TITLE = "The Block (Extended Mix)";
  const TIME_REPORT = 143;
  const EJECTS = [329, 332];
  const added = new Map([
    [1, [
      reports({ get_decks: 2, "deck 1 get_artist": "Bob Marley", "deck 2 get_artist": "Prunk" }),
      reports({ "deck 1 get_filepath": "/Music/Jamming.mp3", "deck 1 get_songlength": 406, "deck 1 get_time elapsed absolute": 0, "deck 1 get_time": 406000 }),
      lines[0].bytes.split("\n").filter((report) => report.includes('"deck 1 ')).map((report) => report.replace("deck 1 ", "deck 3 ")).join("\n"),
    ]],
    [TIME_REPORT, [reports({ "deck 1 get_time elapsed absolute": 64000, "deck 1 get_time": 342000 })]],
    [EJECTS[0], [reports({ "deck 1 get_filepath": "", "deck 1 get_title": "" })]],
    [EJECTS[1], [reports({ "deck 1 loaded": "off", "deck 1 get_bpm": 120, "deck 1 get_title": "Drag a song on this deck to load it" })]],
  ]);
  expect(added.get(1)![2], "deck 3 repeats deck 1").toContain('"deck 3 get_title"');

  // The connection starts with a message that is no report of a deck. Then VirtualDJ sends the recording, and the connection ends.
  const start = (await clock.now()) + 500;
  const shift = start + 500 - lines[0].time;
  const end = lines.at(-1)!.time + shift + 500;
  await giveOs2l(engine, songMessage(126), start);
  for (const { line, time, bytes } of lines) await giveOs2l(engine, [bytes, ...(added.get(line) ?? [])].join("\n"), time + shift);
  await giveOs2l(engine, "", end);
  await toTime(clock, start + LOCKED_MS);
  await expectDecks(page, [], NO_DECK);

  // What the operator sees after a line of the recording: the crossfader in %, and the texts of deck 1 and of deck 2.
  const JAMMING = ["Jamming", "Bob Marley"];
  const BLOCK = [LONG_TITLE, "Prunk"];
  const seen: Array<[string, number, number, string[], string[]]> = [
    ["both decks are stopped", 1, 50, [...JAMMING, "Stopped", "Master deck", "126.00 BPM", "0:00 / 6:46", "Remains 6:46", "Beat 0"], [...BLOCK, "Stopped", "126.00 BPM", "Beat 0"]],
    ["deck 1 plays", 4, 0, [...JAMMING, "Plays", "Master deck", "126.00 BPM", "0:00 / 6:46", "Remains 6:46", "Beat 0"], [...BLOCK, "Stopped", "126.00 BPM", "Beat 0"]],
    ["the position of deck 1 grows", TIME_REPORT, 0, [...JAMMING, "Plays", "Master deck", "126.00 BPM", "1:04 / 6:46", "Remains 5:42", "Beat 46"], [...BLOCK, "Stopped", "126.00 BPM", "Beat 0"]],
    ["the track changes to deck 2", 164, 100, [...JAMMING, "Stopped", "126.00 BPM", "1:04 / 6:46", "Remains 5:42", "Beat 53"], [...BLOCK, "Plays", "Master deck", "126.00 BPM", "Beat 0"]],
    ["the tempo changes", 322, 100, [...JAMMING, "Stopped", "135.84 BPM", "Beat 53"], [...BLOCK, "Plays", "Master deck", "135.84 BPM", "Beat 53"]],
    ["the eject of deck 1 starts", EJECTS[0], 100, [...JAMMING, "No song", "135.84 BPM"], [...BLOCK, "Plays", "Master deck", "Beat 55"]],
    ["deck 1 is empty", EJECTS[1], 100, [...JAMMING, "No song", "135.84 BPM"], [...BLOCK, "Plays", "Master deck", "Beat 56"]],
  ];
  for (const [when, line, crossfader, one, two] of seen) {
    await test.step(`line ${line}: ${when}`, async () => {
      await toTime(clock, lines[line - 1].time + shift + LOCKED_MS);
      await expectDecks(page, [one, two]);
      await expectCrossfader(page, crossfader);
      await checkLayout(page, `Decks when ${when}`);
      await lightsStay(`when ${when}`);
    });
  }

  // The connection ends: the desk says so, and shows no deck.
  await toTime(clock, end + LOCKED_MS);
  await expectDecks(page, [], NOT_CONNECTED);
  await lightsStay("after the end of the connection");

  // The operator types a Report period above the range: the field takes 1000. The show keeps it.
  // A new picture of the engine comes before Enter: the typed text stays in the field.
  await reportPeriodOf(page).fill("2000");
  await clock.advance(LOCKED_MS);
  await settled(page);
  await expect(reportPeriodOf(page), "a new picture keeps the typed text").toHaveValue("2000");
  await reportPeriodOf(page).press("Enter");
  await expect(reportPeriodOf(page)).toHaveValue("1000");
  const saved = testInfo.outputPath("report-period.bossylights");
  await saveAs(page, saved);
  const copy = testInfo.outputPath("report-period-reopened.bossylights");
  copyFileSync(saved, copy);
  await openDesk(page, reopen, copy, device.address, output);
  await openDecks(page);
  await expect(reportPeriodOf(page), "the show opens with its Report period").toHaveValue("1000");
});

/** Runs `dns-sd` with `args`, gives the first value that `found` takes from a line of its output, and ends it. The wait is for the line: the test ends on it. */
async function dnsSd<T>(args: string[], found: (line: string) => T | undefined): Promise<T> {
  const child = spawn("dns-sd", args, { stdio: ["ignore", "pipe", "inherit"] });
  try {
    return await new Promise<T>((done, failed) => {
      child.on("error", failed);
      child.on("exit", (code) => failed(new Error(`dns-sd ${args.join(" ")} ended with code ${code} before it showed the line`)));
      createInterface({ input: child.stdout! }).on("line", (line) => {
        const value = found(line);
        if (value !== undefined) done(value);
      });
    });
  } finally {
    child.kill();
  }
}

/** Opens a TCP connection to the port `port` of this computer, as VirtualDJ does. */
const linkTo = (port: number) =>
  new Promise<Socket>((opened, failed) => {
    const socket = connectSocket(port, "127.0.0.1", () => opened(socket));
    socket.once("error", failed);
  });

test.describe("with the real-time clock", () => {
  test.use({ clockMode: "real" });

  test("The engine announces the Bonjour service _os2l._tcp with the name of its flag and listens on the port of the service. The bytes of a connection to that port reach the clock with the tempo source VirtualDJ: a song message gives its tempo, and a beat message gives its bpm. The desk subscribes to the reports of the decks with the Report period, at the connection and again when the operator changes it", { tag: ["@VDJ-OS2L-LINK", "@VDJ-LINK-LATENCY", "@VDJ-DECKS", "@EXECUTE-LOOK", "@EXECUTE-FILL", "@UNDO"] }, async ({ page, engine, os2lName }) => {
    await page.goto(`/?engine=ws://${engine}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");

    // VDJ-DECKS: no VirtualDJ is connected to this desk.
    await openDecks(page);
    await expectDecks(page, [], NOT_CONNECTED);
    await useLayout(page, "Show");

    // The operator selects VirtualDJ in Execute.
    await openTempo(page);
    const execute = page.getByRole("region", { name: "Execute", exact: true });
    await choose(tempoControlsOf(execute.page()), "Tempo source", "VirtualDJ");
    await expectChoice(tempoControlsOf(execute.page()), "Tempo source", SOURCES, "VirtualDJ");
    await pictureWhere(engine, ({ state }) => state.clock.selected === "VirtualDJ");

    // VirtualDJ with os2lDirectIp on Auto browses _os2l._tcp, resolves the name and connects to its port. `dns-sd` does the same here, for the name of this engine:
    // other engines and the desk of the owner announce their own names, and each engine of a test has a free port.
    const domain = await dnsSd(["-B", "_os2l._tcp"], (line) => {
      const added = /\bAdd\s+\d+\s+\d+\s+(\S+)\s+_os2l\._tcp\.\s+(.+)$/.exec(line);
      return added?.[2] === os2lName ? added[1] : undefined;
    });
    const port = await dnsSd(["-L", os2lName, "_os2l._tcp", domain], (line) => /can be reached at \S+:(\d+) /.exec(line)?.[1]);
    const link = await linkTo(Number(port));
    const requests = createInterface({ input: link })[Symbol.asyncIterator]();
    /** The next message of the desk on the connection is a `subscribe` with the Report period `period`. */
    const expectSubscribe = async (period: number) => {
      const { value } = await waited("answer", () => requests.next());
      expect(JSON.parse(value ?? "null")).toMatchObject({ evt: "subscribe", frequency: String(period), trigger: expect.arrayContaining(["deck 1 get_title", "deck 2 get_title", "crossfader"]) });
    };
    try {
      // VDJ-DECKS: the desk subscribes at the start of the connection, before VirtualDJ sends a byte.
      await expectSubscribe(10);

      // The bytes of the connection: a song message with the tempo 90, then the first beat message of the recording (bpm 126, change, pos 0). The clock has the tempo of each in turn.
      const beat = readBytes().find(({ bytes }) => bytes.includes('"evt":"beat"'))!.bytes;
      link.write(songMessage(90));
      await pictureWhere(engine, ({ state }) => Math.abs(state.clock.bpm - 90) < 0.01);
      link.write(beat);
      await pictureWhere(engine, ({ state }) => Math.abs(state.clock.bpm - 126) < 0.01);

      // VDJ-LINK-LATENCY: the 2 messages of the socket gave the clock a tempo and a beat, so the link reports a latency and a work for each of them, and no refused message. Execute shows the count 2.
      await expect(loadOf(execute), "Execute shows the line Load with the count of the 2 messages").toHaveText(/^Link\W+Count\D*?2\b/);
      expect(await shownLink(execute), "the line Load shows the count of the latency of the link").toBe(2);
      expect(await linkCounts(engine, "after the 2 messages of the socket"), "the link counts the 2 messages of the socket").toEqual({ latency: 2, work: 2, refused: 0 });

      // VDJ-DECKS: the operator changes the Report period, and the desk subscribes again on the same connection. A report of the connection shows in Decks, and the end of the connection too.
      await showLayout(page, "Song");
      await setField(reportPeriodOf(page), 20);
      await expectSubscribe(20);
      // UNDO: the show file keeps the Report period, so Undo gives the last one back, and the desk subscribes with it.
      await pressUndo(page);
      await expect(reportPeriodOf(page)).toHaveValue("10");
      await expectSubscribe(10);
      link.write(reports({ "deck 1 loaded": "on", "deck 1 play": "on", "deck 1 get_title": "Jamming" }));
      await expectDecks(page, [["Jamming", "Plays"]]);

      // VDJ-DECKS: the VirtualDJ of another computer connects too, and the newest connection counts. When it ends, the first one counts again, with what it reported before that.
      const other = await linkTo(Number(port));
      try {
        other.write(reports({ "deck 1 loaded": "on", "deck 1 get_title": "The Block" }));
        await expectDecks(page, [["The Block", "Stopped"]]);
        link.write(reports({ "deck 1 play": "off" }));
      } finally {
        other.destroy();
      }
      await expectDecks(page, [["Jamming", "Stopped"]]);
      link.destroy();
      await expectDecks(page, [], NOT_CONNECTED);
    } finally {
      link.destroy();
    }
  });
});
