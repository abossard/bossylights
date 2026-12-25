import type { Locator, Page } from "@playwright/test";
import { copyFileSync, existsSync, readFileSync } from "node:fs";
import type { Command } from "../../ui/src/engine-api.ts";
import { framePeriod, query, send, sent } from "../api";
import { recordCommands, sentBy } from "../commands";
import { changes, expectShown, type Lit } from "../delta";
import { type Clock, expect, test } from "../engine";
import type { Frame } from "../frames";
import { beatAfter, beatMarkOf, boxOf, cellOf, expectNoBeat, expectNumberOnly, inLayout, openTempo, pressUndo, programmerOf, putTapTempo, sideOfNoBeat, tempoControlsOf, useLayout } from "../layout";
import { afterEngine, afterFile, afterTransitions } from "../settled";

// TEMPO-TAP: the operator sets the tempo in Execute. A Wave FX on the Strobe of the garage rig shows the tempo at the DMX output.
// One beat of the Wave goes from Red 240 to Blue 240 and back. After the same part of a beat the Wave has the same colour at each tempo. Only the time of that part changes.
// The output runs at 60 frames a second in virtual time. At 3600 / N beats a minute a beat has N frames. So each reading falls on a whole frame and has a whole value.
// CELL-TAP-TEMPO (A 140): the operator puts a Tap in a free cell of Execute. The cell shows the tempo in charge, and its Tap sets the tempo as the Tap below the grid does, also after Save and Open.

const OUTPUT = 1;
/** The output sends 60 frames a second, one frame each 1000 / 60 ms of engine time. */
const FRAME_MS = 1000 / 60;
/** The time between the 2 taps of the operator: 25 frames, which is 144 beats a minute. */
const TAP_GAP_MS = 400;
/** A pause that ends a series of taps: more than the 2 s that the engine waits for the next tap. */
const SERIES_PAUSE_MS = 2100;
/** The tempo with no tap, and the time of 1 beat at it, in ms. */
const STEADY_BPM = 120;
const STEADY_BEAT_MS = 60_000 / STEADY_BPM;
/** The window in which "No beat" is at the right side of the Tempo source. */
const WIDE = { width: 1920, height: 1080 };
/** The Strobe at 1/81 to 1/87: Red at 1/81 and Blue at 1/83. The group Side holds only the Strobe. */
const RED = 81;
const BLUE = 83;
const SIDE = "Side";
const WAVE_LOOK = 1;
/** The two swatches of the Wave: Red 240 and Blue 240, as the 16 bit values of the engine (240 * 257). */
const SWATCHES = [
  { red: 240 * 257, green: 0, blue: 0 },
  { red: 0, green: 0, blue: 240 * 257 },
];
/** The engine tempo when no one set it. */
const START_TEMPO = 124;

/** Each channel of universe 1 that is not 0, with its value, for example { "1/21": 5 }. */
const litOf = (channels: number[]): Lit => Object.fromEntries(channels.flatMap((value, at): [string, number][] => (value > 0 ? [[`1/${at + 1}`, value]] : [])));

/** Red and Blue of the Wave after `n` of `of` parts of a beat: Red 240 at the start, Blue 240 at half a beat, Red 240 at a whole beat. */
function colourAfter(n: number, of: number) {
  const blue = (240 * 2 * (n <= of / 2 ? n : of - n)) / of;
  expect(Number.isInteger(blue), `${n}/${of} of a beat gives a whole value`).toBe(true);
  return { red: 240 - blue, blue };
}

/** The frames of the output from the start of the Wave to the part of the beat `n` of `of`, at `bpm` beats a minute. */
function framesAfter(bpm: number, n: number, of: number) {
  const count = (n * 3600) / (of * bpm);
  expect(Number.isInteger(count), `${n}/${of} of a beat at ${bpm} is a whole number of frames`).toBe(true);
  return count;
}

/** The channels of the Strobe that a Wave colour sets. Red and Blue at 0 show as 0, as the debug mode shows them. */
const strobe = ({ red, blue }: { red: number; blue: number }): Lit => ({ [`1/${RED}`]: red, [`1/${RED + 1}`]: 0, [`1/${BLUE}`]: blue });

/** The channels of `lit` that are not 0. */
const nonZero = (lit: Lit): Lit => Object.fromEntries(Object.entries(lit).filter(([, value]) => value !== 0));

/** The debug mode of the output (Q50): each channel of universe 1 that is not 0. */
async function litAt(engine: string): Promise<Lit> {
  const { first, bytes } = await sent(engine, OUTPUT);
  expect({ first, full: bytes.length >= 512 }).toEqual({ first: 1, full: true });
  return litOf(bytes);
}

/** Sends `command` and gives the play that the engine started. */
async function started(engine: string, command: Command) {
  const reply = await send(engine, command);
  expect(reply, JSON.stringify(command)).toHaveProperty("Started");
  return (reply as Extract<typeof reply, { Started: unknown }>).Started.play;
}

/** Turns on the debug mode of the DDP output to `to` in the output list. */
async function debugOf(page: Page, to: string) {
  await useLayout(page, "Outputs");
  const line = page.getByTestId("outputs").getByRole("listitem").filter({ hasText: `DDP to ${to}` });
  await line.getByRole("button", { name: "Debug" }).click();
  const debug = line.getByTestId(`debug-${OUTPUT}`);
  await expect(debug).toHaveCount(1);
  return debug;
}

async function toggle(button: Locator, pressed: boolean) {
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", String(pressed));
}

/** The desk of a test: the page, its engine, the engine time, the frames that the output got, and its debug mode in the UI. */
type Desk = { page: Page; engine: string; clock: Clock; output: () => Frame[]; debug: Locator };

/** The field Tempo and the button Tap of the controls of the tempo in Execute, with the view Show on. The button "Tempo" shows them (EXECUTE-FILL). A Tap in a cell of the grid is another button (A 140). A control that is not there fails the test at once. */
async function tempoControls(desk: Desk) {
  await useLayout(desk.page, "Show");
  const execute = desk.page.getByRole("region", { name: "Execute", exact: true });
  await expect(execute.getByRole("grid")).toHaveCount(1);
  await openTempo(desk.page);
  const [tempo, tap] = [tempoControlsOf(desk.page).getByRole("spinbutton", { name: "Tempo", exact: true }), tempoControlsOf(desk.page).getByRole("button", { name: "Tap", exact: true })];
  expect(await tempo.count(), "Execute has the number field Tempo").toBe(1);
  expect(await tap.count(), "Execute has the button Tap").toBe(1);
  return { tempo, tap };
}

/**
 * Runs `act`, a press or a typing in the UI, and waits until the engine has run the frame of each command that the page sent in it.
 * In virtual time each command runs 1 engine frame, so the frame count of the engine shows that it took them all.
 */
async function operate(desk: Desk, act: () => Promise<void>) {
  const before = (await query(desk.engine)).state.frame;
  const commands = await sentBy(desk.page, act);
  await afterEngine(async () => (await query(desk.engine)).state.frame).toBeGreaterThanOrEqual(before + commands.length);
  return commands;
}

/** The operator types `bpm` into the field Tempo and presses Enter. */
async function typeTempo(desk: Desk, bpm: number) {
  const { tempo } = await tempoControls(desk);
  await operate(desk, async () => {
    await tempo.fill(String(bpm));
    await tempo.press("Enter");
  });
  return tempo;
}

/** The cell shows the tempo in charge as text, in whole beats per minute, and no other number (A 140). */
const shows = (cell: Locator, bpm: number) => expect(cell, `the cell shows the tempo ${bpm}`).toContainText(new RegExp(`(^|\\D)${bpm}(\\D|$)`));

/** The operator presses `tap`. The press sends one tap. */
const tapOnce = async (desk: Desk, tap: Locator) => expect(await operate(desk, () => tap.click()), "a press on Tap sends one tap").toEqual(["TapTempo"]);

/** The first tap of a series. The last event before it is a command, so it comes on a frame. */
async function tapFirst(desk: Desk, tap: Locator) {
  expect(await send(desk.engine, "ReleaseChannels")).toBe("Accepted");
  await tapOnce(desk, tap);
}

/** The next tap of a series, `gap` frames of the output after the tap before it. The tap before it ran the first of these frames. A `gap` of 1 and a multiple of 3 gives a whole number of ms, so the tap comes on a frame. */
async function tapAfter(desk: Desk, tap: Locator, gap: number) {
  await desk.clock.advance(Math.round((gap - 1) * FRAME_MS));
  await tapOnce(desk, tap);
}

/** The operator presses `tap` twice, 25 frames apart: 144 beats a minute. */
async function tapTwice(desk: Desk, tap: Locator) {
  await tapFirst(desk, tap);
  await tapAfter(desk, tap, 25);
}

/** The operator selects `source` in the choice Tempo source of the controls of the tempo. */
async function selectSource(desk: Desk, source: string) {
  const choice = tempoControlsOf(desk.page).getByRole("radiogroup", { name: "Tempo source", exact: true }).getByRole("radio", { name: source, exact: true });
  await operate(desk, () => choice.click());
  await expect(choice).toHaveAttribute("aria-checked", "true");
}

/**
 * Starts the Wave, and reads the output after each part of a beat in `reads`: the last frame in the frame log of the device, the debug mode of the engine and the debug mode in the UI.
 * Each reading gives the colour of the Wave at that part of a beat, with no other channel changed. Then it stops the Wave: the output goes back to what it was before.
 */
async function playWave(desk: Desk, bpm: number, reads: Array<[number, number]>) {
  const { page, engine, clock, output, debug } = desk;
  await useLayout(page, "Outputs");
  await clock.now();
  const rest = await litAt(engine);
  const first = output().length;
  const play = await started(engine, { StartLook: { look: WAVE_LOOK } });
  let passed = 0;
  for (const [n, of] of reads) {
    // Advance to the middle of the frame after the part of the beat, so the last frame of the span is the frame of the part.
    const count = framesAfter(bpm, n, of);
    const until = Math.floor((count + 0.5) * FRAME_MS);
    await clock.advance(until - passed);
    passed = until;
    const wave = output().slice(first);
    const colour = colourAfter(n, of);
    const why = `${n}/${of} of a beat after the start of the Wave at ${bpm} beats a minute`;
    expect(wave.length - 1, `the last frame is ${why}`).toBe(count);
    expect(changes(rest, litOf(wave[0].channels)), "the Wave starts on Red 240").toEqual({ [`1/${RED}`]: 240 });
    expect(changes(rest, litOf(wave.at(-1)!.channels)), `the frame of ${why}`).toEqual(nonZero(strobe(colour)));
    expect(changes(rest, await litAt(engine)), `the debug mode of the engine at ${why}`).toEqual(nonZero(strobe(colour)));
    await inLayout(page, "Outputs", () => expectShown(debug, strobe(colour)));
  }
  expect(await send(engine, { StopLook: { play } })).toBe("Accepted");
  await clock.advance(await framePeriod(engine));
  expect(changes(rest, await litAt(engine)), "the output goes back to rest when the Wave stops").toEqual({});
}

/** The Red values of the frames from index `from` of `wave` to the end. */
const redOf = (wave: Frame[], from = 0) => wave.slice(from).map((frame) => frame.channels[RED - 1]);

/** How far Red falls in 1 frame at `bpm` beats a minute: 240 in a half beat of 1800 / bpm frames. */
const stepAt = (bpm: number) => (480 * bpm) / 3600;

/** The decrease of Red between each 2 frames that follow each other in `reds`. */
const stepsOf = (reds: number[]) => new Set(reds.slice(1).map((value, at) => reds[at] - value));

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

test("type a BPM from 30 to 300 in Execute, or tap the beat: a running Wave goes faster or slower at the DMX output, with the same colour after the same part of a beat. The show file keeps the BPM, and after the desk opens it the same Wave gives the same output. A Tap in a free cell of Execute shows the tempo in charge and sets the tempo as the Tap below the grid does, also after the desk opens the show file again. The tempo is the average of the last 8 taps of a series, and a clearly different tap starts a new series. The Beat marks beside each Tap go on by 1 with each tap and with each beat", { tag: ["@TEMPO-TAP", "@CELL-TAP-TEMPO", "@EXECUTE-LOOK", "@EXECUTE-FILL", "@TEMPO-LIVE", "@TAP-AVERAGE", "@BEAT-MARKS", "@UNDO"] }, async ({ page, engine, network, frames: allFrames, clock, reopen }, testInfo) => {
  const device = await network.plug("Strip");
  const to = device.address;
  const output = () => allFrames().filter((frame) => frame.device === device.name);
  await page.goto(`/?engine=ws://${engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  await recordCommands(page);

  // The output of OUT-DDP at 60 frames a second, in debug mode. The Strobe is dark.
  expect(await send(engine, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: "60" } })).toBe("Accepted");
  const debug = await debugOf(page, to);
  const desk: Desk = { page, engine, clock, output, debug };
  expect(await litAt(engine)).toEqual({ "1/21": 5 });

  // The group Side holds the Strobe: select the Strobe, type the name Side and store the group. Then clear the selection.
  await useLayout(page, "Programmer");
  const programmer = programmerOf(page);
  const strobeButton = programmer.getByRole("button", { name: "Strobe", exact: true });
  await toggle(strobeButton, true);
  await programmer.getByLabel("Group name", { exact: true }).fill(SIDE);
  await programmer.getByRole("button", { name: "Store group", exact: true }).click();
  await expect(programmer.getByRole("group", { name: "Groups", exact: true }).getByRole("button", { name: SIDE, exact: true })).toHaveCount(1);
  await toggle(strobeButton, false);

  // The desk has no control that makes or plays a Wave (FX-2D replaces it), so the test makes it through the engine API: one beat from Red 240 to Blue 240 and back, on the group Side.
  expect(await send(engine, { PutPattern: { look: WAVE_LOOK, name: "Side wave", pattern: { Wave: { target: { Group: { group: SIDE } }, period: 1, palette: { Inline: SWATCHES } } } } })).toBe("Accepted");

  // Execute shows the engine tempo in the field Tempo, and has the button Tap next to it.
  const { tempo } = await tempoControls(desk);
  await expect(tempo).toHaveValue(String(START_TEMPO));

  // The operator types a BPM and the Wave follows it. After a sixth of a beat and after half a beat the Wave has the same colour at each tempo, and each tempo takes its own time:
  // at 120 it takes 5 and 15 frames, at 300 it takes 2 and 6 frames, at 30 it takes 20 and 60 frames. 30 and 300 are the ends of the range.
  for (const bpm of [120, 300, 30]) {
    const field = await typeTempo(desk, bpm);
    await expect(field).toHaveValue(String(bpm));
    await playWave(desk, bpm, [[1, 6], [3, 6]]);
  }

  // A BPM outside the range 30 to 300 does not make the Wave faster than 300 or slower than 30: the tempo stays at 120, or the desk takes the end of the range.
  // After a sixth of a beat at 120 the Wave has Red 160 and Blue 80. At 300 it has gone further, at 30 it has not gone as far.
  await typeTempo(desk, 120);
  const unchanged = nonZero(strobe(colourAfter(1, 6)));
  for (const [typed, end] of [[301, 300], [29, 30]] as const) {
    await typeTempo(desk, typed);
    await useLayout(page, "Outputs");
    await clock.now();
    const rest = await litAt(engine);
    const first = output().length;
    const play = await started(engine, { StartLook: { look: WAVE_LOOK } });
    await clock.advance(Math.floor((framesAfter(120, 1, 6) + 0.5) * FRAME_MS));
    const wave = output().slice(first);
    const got = changes(rest, litOf(wave.at(-1)!.channels));
    // The same count of frames after the start of the Wave as in the other cases, so each tempo gives its own colour.
    expect(wave.length - 1, `the last frame is ${framesAfter(120, 1, 6)} frames after the start`).toBe(framesAfter(120, 1, 6));
    const clamped = nonZero(strobe(colourAfter(framesAfter(120, 1, 6) * end, 3600)));
    expect([unchanged, clamped], `${typed} beats a minute gives 120 or ${end}`).toContainEqual(got);
    expect(await send(engine, { StopLook: { play } })).toBe("Accepted");
    await clock.advance(await framePeriod(engine));
    await typeTempo(desk, 120);
  }

  // A running Wave changes its speed when the operator types a new BPM: Red falls 4 in each frame at 30, and 8 in each frame at 60.
  await typeTempo(desk, 30);
  await useLayout(page, "Outputs");
  await clock.now();
  const slow = output().length;
  const running = await started(engine, { StartLook: { look: WAVE_LOOK } });
  await clock.advance(Math.floor((framesAfter(30, 1, 6) + 0.5) * FRAME_MS));
  const before = output().length;
  expect(stepsOf(redOf(output().slice(slow))), "Red falls by the same step in each frame at 30 beats a minute").toEqual(new Set([stepAt(30)]));
  await typeTempo(desk, 60);
  await clock.now();
  const after = output().length;
  await clock.advance(Math.floor((framesAfter(60, 1, 6) + 0.5) * FRAME_MS));
  const run = output().slice(slow);
  expect(stepsOf(redOf(run, after - slow)), "Red falls by twice the step in each frame at 60 beats a minute").toEqual(new Set([stepAt(60)]));
  expect(stepsOf(redOf(run.slice(0, before - slow))), "the frames before the typing keep their step").toEqual(new Set([stepAt(30)]));
  expect(await litAt(engine), "the debug mode shows the last frame of the Wave").toEqual(litOf(run.at(-1)!.channels));
  expect(await send(engine, { StopLook: { play: running } })).toBe("Accepted");
  await clock.advance(await framePeriod(engine));

  // The tempo is 60. The operator saves the show with "Save as…". The desk opens a copy in a new engine, after the engine before it stops its outputs.
  const saved = testInfo.outputPath("tempo.bossylights");
  await saveAs(page, saved);
  await afterFile(saved, () => existsSync(saved) && readFileSync(saved, "utf8").includes(`"${SIDE}"`)).toBe(true);
  const copy = testInfo.outputPath("tempo-opened.bossylights");
  copyFileSync(saved, copy);
  const again = await reopen(copy);
  await page.goto(`/?engine=ws://${again.engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  await recordCommands(page);
  const opened: Desk = { page, engine: again.engine, clock: again.clock, output, debug: await debugOf(page, to) };

  // The field Tempo shows 60 and not the start tempo, and the same Wave gives the same output as before the save: Red 160 and Blue 80 after a sixth of a beat, which takes 10 frames, then Blue 240.
  const { tempo: kept } = await tempoControls(opened);
  await expect(kept).toHaveValue("60");
  expect(await send(again.engine, { PutPattern: { look: WAVE_LOOK, name: "Side wave", pattern: { Wave: { target: { Group: { group: SIDE } }, period: 1, palette: { Inline: SWATCHES } } } } })).toBe("Accepted");
  await playWave(opened, 60, [[1, 6], [3, 6]]);

  // The operator taps the beat twice. The last event before the first tap is a command, so the first tap comes on a frame. The second tap comes 400 ms of engine time after the frame of the first,
  // so the taps are 25 frames apart: 416.67 ms, which is 144 beats a minute. The field Tempo shows it, and a Wave that starts now has a beat of 25 frames:
  // after a fifth of a beat (5 frames) it has Red 144 and Blue 96, after two fifths (10 frames) Red 48 and Blue 192.
  const { tap, tempo: tapped } = await tempoControls(opened);
  expect(await send(opened.engine, "ReleaseChannels")).toBe("Accepted");
  // Each tap is one command, and a command takes one frame. Another command in a tap would make the interval of the taps longer than 25 frames.
  expect(await operate(opened, () => tap.click()), "a press on Tap sends one tap").toEqual(["TapTempo"]);
  await opened.clock.advance(TAP_GAP_MS);
  expect(await operate(opened, () => tap.click()), "a press on Tap sends one tap").toEqual(["TapTempo"]);
  await afterEngine(async () => Number(await tapped.inputValue())).toBeCloseTo(144, 0);
  await playWave(opened, 144, [[1, 5], [2, 5]]);

  // CELL-TAP-TEMPO: the operator presses the free cell on column 1, row 1 of Execute, then "Tap tempo" in the list "Control in this cell". The cell holds a Tap, and it shows 144: the tempo in charge from the taps.
  const cell = await putTapTempo(page, 1, 1);
  const cellTap = cell.getByRole("button", { name: "Tap", exact: true });
  await shows(cell, 144);
  const { tempo: field } = await tempoControls(opened);
  await expect(field).toHaveValue("144");

  // A tempo that the operator types ends the taps, and the cell shows it: 60. Then the Tap in the cell sets 144 as the Tap below the grid does, and the field and the cell show it.
  expect(await sentBy(page, async () => void (await typeTempo(opened, 60))), "the window sends only the tempo, and the engine ends the taps").toEqual([{ SetInternalTempo: { bpm: 60 } }]);
  await expect(field).toHaveValue("60");
  await shows(cell, 60);
  await tapTwice(opened, cellTap);
  await expect(field).toHaveValue("144");
  await shows(cell, 144);
  await playWave(opened, 144, [[1, 5], [2, 5]]);

  // The operator saves the show with "Save as…" while the tapped 144 is in charge: the file keeps the tempo of the number, 60, and not the tapped 144, and it keeps the cell.
  const savedCell = testInfo.outputPath("tempo-cell.bossylights");
  await saveAs(page, savedCell);
  await afterFile(savedCell, () => existsSync(savedCell) && readFileSync(savedCell, "utf8").includes(`"${SIDE}"`)).toBe(true);
  const copyCell = testInfo.outputPath("tempo-cell-opened.bossylights");
  copyFileSync(savedCell, copyCell);
  const last = await reopen(copyCell);
  await page.goto(`/?engine=ws://${last.engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  await recordCommands(page);
  const reopened: Desk = { page, engine: last.engine, clock: last.clock, output, debug: await debugOf(page, to) };

  // After the desk opens the file, the cell holds the Tap and shows 60, and the field shows 60. The same Wave gives the same output as before the save.
  const { tempo: kept2 } = await tempoControls(reopened);
  const cellAgain = cellOf(page, 1, 1);
  await expect(cellAgain.getByRole("button", { name: "Tap", exact: true })).toHaveCount(1);
  await shows(cellAgain, 60);
  await expect(kept2).toHaveValue("60");
  expect(await send(last.engine, { PutPattern: { look: WAVE_LOOK, name: "Side wave", pattern: { Wave: { target: { Group: { group: SIDE } }, period: 1, palette: { Inline: SWATCHES } } } } })).toBe("Accepted");
  await playWave(reopened, 60, [[1, 6], [3, 6]]);

  // The Tap in the cell sets 144 again: the cell and the field show it, and the Wave runs at 144.
  await tempoControls(reopened);
  await tapTwice(reopened, cellAgain.getByRole("button", { name: "Tap", exact: true }));
  await expect(kept2).toHaveValue("144");
  await shows(cellAgain, 144);
  await playWave(reopened, 144, [[1, 5], [2, 5]]);

  // BEAT-MARKS: the marks beside the Tap of the cell and beside the Tap of the controls show the same beat.
  const { tap: panelTap } = await tempoControls(reopened);
  const againTap = cellAgain.getByRole("button", { name: "Tap", exact: true });
  let mark = 0;
  const expectMark = (beat: number, why: string) => {
    mark = beat;
    return afterTransitions(page, async () => [await beatMarkOf(cellAgain), await beatMarkOf(tempoControlsOf(page))], why).toEqual([beat, beat]);
  };
  /** The next taps of a series, each after its gap in frames. Each tap is the next beat, also a tap that is early or late: the lit mark goes on by exactly 1. */
  const tapSeries = async (tap: Locator, gaps: number[]) => {
    for (const gap of gaps) {
      await tapAfter(reopened, tap, gap);
      await expectMark(beatAfter(mark), `a tap ${gap} frames after the tap before it is the next beat`);
    }
  };
  const readMark = async () => {
    await afterTransitions(page, async () => (mark = await beatMarkOf(cellAgain))).toBeGreaterThan(0);
    await expectMark(mark, "the 2 Beat marks show the same beat");
  };

  // TAP-AVERAGE: a typed tempo ends the taps. A new series has the gaps 25, 25 and 22 frames: the last tap is early. The tempo is the average, 24 frames or 150, and not the 164 of the last gap: it stays nearer to 144. The Wave has a beat of 24 frames.
  await typeTempo(reopened, 60);
  await tapFirst(reopened, againTap);
  await readMark();
  await tapSeries(againTap, [25, 25, 22]);
  await expect(kept2).toHaveValue("150");
  await shows(cellAgain, 150);
  await playWave(reopened, 150, [[1, 6], [3, 6]]);

  // A pause of more than 2 s ends the series: the next 2 taps set 90 at once, with no gap of the series before.
  await tempoControls(reopened);
  await last.clock.advance(SERIES_PAUSE_MS);
  await tapFirst(reopened, againTap);
  await readMark();
  await tapSeries(againTap, [40]);
  await expect(kept2).toHaveValue("90");

  // With no pause, a gap of 28 frames after a gap of 40 is a new tempo: 1 tap on the Tap of the controls sets it at once, 129. An average with the gap before it is 106.
  await tapSeries(panelTap, [28]);
  await expect(kept2).toHaveValue("129");

  // The series goes on, with a late tap in it. The last 8 taps have 7 gaps of 25 frames, so the tempo is 144. With one more tap it is 142, and with all the taps of the series it is 139. The Wave has a beat of 25 frames.
  await tapSeries(panelTap, [28, 25, 28, 25, 25, 25, 25, 25, 25, 25]);
  await expect(kept2).toHaveValue("144");
  await shows(cellAgain, 144);
  await playWave(reopened, 144, [[1, 5], [2, 5]]);

  // With no tap the marks follow the beat clock of the engine: at 120 the lit mark goes on by 1 after each 500 ms, read in the middle of a beat.
  await typeTempo(reopened, STEADY_BPM);
  const { beat } = (await query(last.engine)).state.clock;
  await last.clock.advance(Math.round((1.5 - (beat % 1)) * STEADY_BEAT_MS));
  await readMark();
  for (let count = 1; count <= 4; count += 1) {
    await last.clock.advance(STEADY_BEAT_MS);
    await expectMark(beatAfter(mark), `the beat ${count} at 120 lights the next mark`);
  }

  // The operator selects VirtualDJ, which sends nothing: "No beat" shows and each Tap says "Number only", and no Tap moves. A press on Tap still sends its tap, and the tempo stays 120.
  const taps = [againTap, panelTap];
  const says = async (silent: boolean) => {
    await expectNoBeat(page, silent);
    for (const each of taps) await expectNumberOnly(each, silent);
  };
  await says(false);
  const boxes = await Promise.all(taps.map(boxOf));
  await selectSource(reopened, "VirtualDJ");
  await says(true);
  expect(await Promise.all(taps.map(boxOf)), "each Tap keeps its place and its size").toEqual(boxes);
  // "No beat" is directly below the choice in the window of the test, where the region is too narrow for both. In a window of 1920 px it is at the right side of the choice.
  expect(await sideOfNoBeat(page)).toBe("below");
  const usual = page.viewportSize()!;
  await page.setViewportSize(WIDE);
  await says(true);
  expect(await sideOfNoBeat(page)).toBe("right");
  await page.setViewportSize(usual);
  await tapTwice(reopened, againTap);
  await expect(kept2).toHaveValue("120");
  await shows(cellAgain, 120);

  // The operator selects Number: the 2 texts go. Undo gives VirtualDJ back with the 2 texts (UNDO). With Number again, 2 taps set 144.
  await selectSource(reopened, "Number");
  await says(false);
  await pressUndo(page);
  await says(true);
  await selectSource(reopened, "Number");
  await says(false);
  expect(await Promise.all(taps.map(boxOf)), "each Tap keeps its place and its size").toEqual(boxes);
  await tapTwice(reopened, panelTap);
  await expect(kept2).toHaveValue("144");
  await shows(cellAgain, 144);
});
