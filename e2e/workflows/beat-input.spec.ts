import type { Locator, Page } from "@playwright/test";
import { copyFileSync, readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { query, send, sent } from "../api";
import { timeOf } from "../checks";
import { recordCommands, sentBy } from "../commands";
import { clickAt, CLICK_GAP_MS, clickTrack, giveSamples } from "../click-track";
import { type Clock, expect, test } from "../engine";
import type { Frame } from "../frames";
import { useLayout } from "../layout";

// BEAT-CLICK-TRACK (FR5, DP5): the crate `beat-input` gives the clock the beats of the sound that the engine hears, with the tempo source Audio.
// In virtual time no audio device is open. The test gives the engine the samples of the sound click_120 by engine time (`e2e/click-track.ts`): a kick on each beat of 120 beats a minute.
// The operator records a cue stack, gives its button the Start Beat, and saves the show. Two new engines open copies of that show. In each of them the operator types the tempo 60,
// selects the tempo source Audio, the test gives the samples, and the operator presses the button a quarter beat after a click. The look starts in the DMX frame on the next click.
// Each kick event of the analysis is a beat of the source Audio, and its time is the end of its block less the delay of the kick (61.15 ms). The kick events of click_120 come 3 or 4 blocks
// (50 or 67 ms) after their click, so the time of each beat is 11 ms before its click or 6 ms after it, and the look starts in 35 ms of the click (AUDIO-LOCK).
// Without the delay the time of each beat would be 50 ms or more after its click. The DMX frames of the 2 runs are equal.
// The route `POST /test/samples?time=<ms>` takes the bytes of the samples (A 159, `decisions/beat-audio-and-song.md`; `e2e/click-track.ts`).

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
  await expect.poll(() => litAt(engine)).toEqual({ first: 1, full: true, lit });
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
  await expect.poll(async () => (await query(desk.engine)).state.frame).toBeGreaterThanOrEqual(frames + commands.length);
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

/** What a run gives: each frame of the output from the press on, with its engine time and its channels, and the index of the first frame that is not at rest. */
type Run = { rows: Array<{ t: number; channels: number[] }>; at: number };

test("With the tempo source Audio and the samples of the sound click_120 by engine time, a button with Start Beat starts in the DMX frame on the next click, within 35 ms of it, and a second engine with the same show gives equal DMX frames", { tag: ["@BEAT-CLICK-TRACK"] }, async ({ page, engine, frames, network, reopen }, testInfo) => {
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

  // The operator saves the show with "Save as…": the file holds the Start Beat. Each run opens its own copy of the file in a new engine.
  // The copies are made before the first run: the first run removes the outputs of this engine, and this engine saves that into its file.
  const saved = testInfo.outputPath("click-track.bossylights");
  await saveAs(page, saved);
  await expect.poll(() => readFileSync(saved, "utf8").includes('"Beat"')).toBe(true);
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
   */
  const listen = async (copy: string): Promise<Run> => {
    const { engine: AGAIN, clock } = await reopen(copy);
    await page.goto(`/?engine=ws://${AGAIN}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    await recordCommands(page);
    const debugAgain = await debugOf(page, device.address);
    await expectOutput(AGAIN, debugAgain, REST);
    const desk: Desk = { page, engine: AGAIN, clock, debug: debugAgain, output };
    await expect(stack).toHaveAttribute("aria-pressed", "false");

    const tempo = execute.getByRole("spinbutton", { name: "Tempo", exact: true });
    await setField(tempo, 60);
    await expect(tempo).toHaveValue("60");
    await expect.poll(async () => (await query(AGAIN)).state.clock.bpm).toBe(60);
    await selectSource(desk, execute, "Audio");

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
    return { rows, at };
  };

  const one = await listen(copyOne);
  const two = await listen(copyTwo);
  expect(two.at, "the second run starts the cue stack in the same frame").toBe(one.at);
  expect(two.rows, "the DMX frames of the 2 runs are equal: the same engine times and the same channels").toEqual(one.rows);
});
