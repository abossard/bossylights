import type { Locator, Page } from "@playwright/test";
import { copyFileSync, readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import type { Command } from "../../ui/src/engine-api.ts";
import { framePeriod, query, send, sent } from "../api";
import { timeOf } from "../checks";
import { recordCommands, sentBy } from "../commands";
import { breakBeat, breakBeatAt, clickAt, CLICK_GAP_MS, clickTrack, giveSamples } from "../click-track";
import { type Clock, expect, test } from "../engine";
import type { Frame } from "../frames";
import { useLayout } from "../layout";
import { afterEngine, afterFile } from "../settled";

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

const OUTPUT = 12;

/** Each channel of universe 1 that is not 0, with its value, for example { "1/21": 5 }. */
type Lit = Record<string, number>;

const litOf = (channels: number[]): Lit => Object.fromEntries(channels.flatMap((value, at): [string, number][] => (value > 0 ? [[`1/${at + 1}`, value]] : [])));

/** The output at rest: only the colour macro of the Mover, 5 at 1/21. */
const REST: Lit = { "1/21": 5 };
/** The UV wash of the garage rig (Q58) has its dimmer at 1/27: full intensity gives 255. */
const UV_FULL: Lit = { ...REST, "1/27": 255 };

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
  const intensity = page.getByRole("region", { name: "Programmer" }).getByRole("slider", { name: "Intensity" });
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
  const programmer = page.getByRole("region", { name: "Programmer" });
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

/** The operator presses `source` in the choice "Tempo source" in Execute. The choice shows it. */
async function selectSource(desk: Desk, execute: Locator, source: Source) {
  expect(await execute.getByRole("radiogroup", { name: "Tempo source", exact: true }).count(), "Execute has the choice Tempo source").toBe(1);
  await operated(desk, () => choose(execute, "Tempo source", source));
  await expectChoice(execute, "Tempo source", SOURCES, source);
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
const switchOf = (execute: Locator) => execute.getByRole("button", { name: "Start on audio beats", exact: true });

/** Checks that Execute has the switch Start on audio beats, and that it is on or off. */
async function expectSwitch(execute: Locator, on: boolean) {
  expect(await switchOf(execute).count(), "Execute has the switch Start on audio beats").toBe(1);
  await expect(switchOf(execute)).toHaveAttribute("aria-pressed", String(on));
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
  const programmer = page.getByRole("region", { name: "Programmer" });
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

/** Opens the show file `copy` in a new engine and shows it in the page, with the debug mode of the output that sends to `address`. The output is at rest. */
async function openDesk(page: Page, reopen: Reopen, copy: string, address: string, output: () => Frame[]): Promise<Desk> {
  const { engine, clock } = await reopen(copy);
  await page.goto(`/?engine=ws://${engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  await recordCommands(page);
  const debug = await debugOf(page, address);
  await expectOutput(engine, debug, REST);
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

/** What a run gives: each frame of the output from the press on, with its engine time and its channels, and the index of the first frame that is not at rest. */
type Run = { rows: Array<{ t: number; channels: number[] }>; at: number; off: { rows: Array<{ t: number; channels: number[] }>; at: number } };

test("With the tempo source Audio and the samples of the sound click_120 by engine time, a button with Start Beat starts in the DMX frame on the next click, within 35 ms of it, and a second engine with the same show gives equal DMX frames. With the switch Start on audio beats off it starts in the first frame after the press, FX still follow the beats of Audio, and the show file keeps the switch", { tag: ["@BEAT-CLICK-TRACK", "@START-AUDIO-SWITCH"] }, async ({ page, engine, frames, network, reopen }, testInfo) => {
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

    const tempo = execute.getByRole("spinbutton", { name: "Tempo", exact: true });
    await setField(tempo, 60);
    await expect(tempo).toHaveValue("60");
    await afterEngine(async () => (await query(AGAIN)).state.clock.bpm).toBe(60);
    await selectSource(desk, execute, "Audio");
    await expectSwitch(execute, false);

    await giveSamples(AGAIN, clickTrack(), FIRST_SAMPLE_MS);
    await clock.now();
    const given = output().length;
    const press = clickAt(FIRST_SAMPLE_MS, PRESS_AFTER) + CLICK_GAP_MS / 4;
    await toTime(clock, press);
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
    await expectChoice(execute, "Tempo source", SOURCES, "Audio");
    await expectSwitch(execute, final);

    // The samples come again in the new engine. The press shows the switch: on, the cue stack waits for the next click, off, it starts in the first frame after the press.
    await giveSamples(reopened.engine, clickTrack(), FIRST_SAMPLE_MS);
    await reopened.clock.now();
    const kept = await pressAfterClick(reopened, stack, PRESS_AFTER);
    if (final) expectWaited(kept);
    else expectAtOnce(kept);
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
// The test gives the samples of break_174 by engine time and counts the passes of the Wave in 12 beats of the sound: 6 passes with 72 to 144, one on each second beat, and 12 with 100 to 200, one on each beat.
// In these 12 beats the clock has the tempo of the analysis with 72 to 144. Before beat 37 and after beat 52 of break_174, rule E of AUDIO-LOCK gives another tempo with 72 to 144: the item AUDIO-TEMPO-DRIFT repairs that.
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

/** The Wave starts on this beat of break_174 (the first beat is 0). The test counts its passes from the beat PASS_FROM for PASS_BEATS beats of the sound. */
const PASS_START = 36;
const PASS_FROM = 38;
const PASS_BEATS = 12;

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
 * The test gives the passes of the Wave from the engine time `from` to `to`, in the frames of the output. The debug mode of the output sends the last frame.
 * Then the Wave stops, and the output and the debug mode in the UI go back to rest. The test reads the debug mode in the UI only at rest, as the test of BEAT-CLICK-TRACK does for its Wave.
 */
async function wavePasses(desk: Desk, start: number, from: number, to: number) {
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
  return passesOf(rows);
}

/** The operator presses `range` in the choice "BPM range" in Execute. The choice shows it. */
async function selectRange(desk: Desk, execute: Locator, range: string) {
  expect(await execute.getByRole("radiogroup", { name: "BPM range", exact: true }).count(), "Execute has the choice BPM range").toBe(1);
  await operated(desk, () => choose(execute, "BPM range", range));
  await expectChoice(execute, "BPM range", RANGES, range);
}

/**
 * The test gives the samples of break_174 with the engine time FIRST_SAMPLE_MS for the first sample, starts the Wave on the beat PASS_START of the sound,
 * and gives the passes of the Wave from the beat PASS_FROM for PASS_BEATS beats.
 */
async function passesInBreak(desk: Desk) {
  await giveSamples(desk.engine, breakBeat(), FIRST_SAMPLE_MS);
  await desk.clock.now();
  return wavePasses(desk, breakBeatAt(FIRST_SAMPLE_MS, PASS_START), breakBeatAt(FIRST_SAMPLE_MS, PASS_FROM), breakBeatAt(FIRST_SAMPLE_MS, PASS_FROM + PASS_BEATS));
}

test("Execute has the choice BPM range beside the Tempo source, with 72 to 144 at first. With the tempo source Audio and the samples of the sound break_174 by engine time, a Wave of 1 beat makes one pass on each second beat of the sound with 72 to 144, and one pass on each beat with 100 to 200. The BPM range does not change the tempo that the operator types with the source Number, and the show file keeps it", { tag: ["@BEAT-BPM-RANGE"] }, async ({ page, engine, clock, frames, network, reopen }, testInfo) => {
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

  // Execute has the choice BPM range beside the Tempo source. A new desk has 72 to 144 and the source Number.
  const execute = page.getByRole("region", { name: "Execute", exact: true });
  expect(await execute.getByRole("radiogroup", { name: "BPM range", exact: true }).count(), "Execute has the choice BPM range").toBe(1);
  await expectChoice(execute, "BPM range", RANGES, START_RANGE);
  await expectChoice(execute, "Tempo source", SOURCES, "Number");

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
  const tempo = execute.getByRole("spinbutton", { name: "Tempo", exact: true });
  await setField(tempo, NUMBER_BPM);
  await expect(tempo).toHaveValue(String(NUMBER_BPM));
  await afterEngine(async () => (await query(engine)).state.clock.bpm).toBe(NUMBER_BPM);
  const typedFrom = Math.ceil(await clock.now()) + 100;
  const typed = await wavePasses(desk, typedFrom, typedFrom, typedFrom + (NUMBER_BEATS * 60_000) / NUMBER_BPM);
  expect(Math.round(typed), `with the source Number and 100 to 200 the Wave makes one pass on each beat of the tempo that the operator typed: ${typed}`).toBe(NUMBER_BEATS);

  // The first run: a new engine opens the first copy. The BPM range is 72 to 144. The operator selects the source Audio. The Wave makes one pass on each second beat of break_174.
  const one = await openDesk(page, reopen, copyOne, device.address, output);
  await expectChoice(execute, "BPM range", RANGES, START_RANGE);
  await selectSource(one, execute, "Audio");
  const half = await passesInBreak(one);
  expect(Math.round(half), `with 72 to 144 the Wave makes one pass on each second beat of break_174: ${half} passes in ${PASS_BEATS} beats`).toBe(PASS_BEATS / 2);

  // The second run: a new engine opens the second copy. The operator selects the source Audio and the BPM range 100 to 200. The Wave makes one pass on each beat of break_174.
  const two = await openDesk(page, reopen, copyTwo, device.address, output);
  await expectChoice(execute, "BPM range", RANGES, START_RANGE);
  await selectSource(two, execute, "Audio");
  await selectRange(two, execute, FAST_RANGE);
  const whole = await passesInBreak(two);
  expect(Math.round(whole), `with 100 to 200 the Wave makes one pass on each beat of break_174: ${whole} passes in ${PASS_BEATS} beats`).toBe(PASS_BEATS);

  // The operator saves the show. A new engine opens a copy of the file: it shows the source Audio and the BPM range 100 to 200, and the Wave makes the same passes.
  const fast = testInfo.outputPath("fast-range-saved.bossylights");
  await saveAs(page, fast);
  const again = testInfo.outputPath("fast-range-reopened.bossylights");
  copyFileSync(fast, again);
  const reopened = await openDesk(page, reopen, again, device.address, output);
  await expectChoice(execute, "Tempo source", SOURCES, "Audio");
  await expectChoice(execute, "BPM range", RANGES, FAST_RANGE);
  const kept = await passesInBreak(reopened);
  expect(Math.round(kept), `the show file keeps 100 to 200: the Wave makes one pass on each beat of break_174 again: ${kept} passes in ${PASS_BEATS} beats`).toBe(Math.round(whole));
});
