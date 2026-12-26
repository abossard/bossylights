import type { Locator, Page } from "@playwright/test";
import { copyFileSync, existsSync, readFileSync } from "node:fs";
import { framePeriod, query, send, sent } from "../api";
import { timeOf } from "../checks";
import { recordCommands, sentBy } from "../commands";
import { changes, expectShown, type Lit } from "../delta";
import { recordBeatChase, stack } from "../cue-stacks";
import { type Clock, expect, test } from "../engine";
import type { Frame } from "../frames";
import { beatAfter, beatMarkOf, boxOf, cellOf, expectNoBeat, expectNumberOnly, inLayout, openTempo, pressUndo, putTapTempo, sideOfNoBeat, tempoControlsOf, useLayout } from "../layout";
import { afterEngine, afterFile, afterTransitions } from "../settled";

// TEMPO-TAP: the operator sets the tempo in Execute. A chase in beats on the Strobe of the garage rig shows the tempo at the DMX output.
// Its 2 cues, Red and Blue, have a Fade in of half a beat and no Hold: the light goes up to Red, then to Blue. After the same part of a beat the chase has the same colour at each tempo. Only the time of that part changes.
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
/** The Strobe at 1/81 to 1/87: Red at 1/81 and Blue at 1/83. */
const RED = 81;
const BLUE = 83;
/** The number of the cue stack with the chase. */
const CHASE = 1;
/** The engine tempo when no one set it. */
const START_TEMPO = 124;

/** Each channel of universe 1 that is not 0, with its value, for example { "1/21": 5 }. */
const litOf = (channels: number[]): Lit => Object.fromEntries(channels.flatMap((value, at): [string, number][] => (value > 0 ? [[`1/${at + 1}`, value]] : [])));

/** Red and Blue of the chase after `n` of `of` parts of its first beat: dark at the start, Red 255 at half a beat, Blue 255 at a whole beat. */
function colourAfter(n: number, of: number) {
  const up = (255 * 2 * n) / of;
  expect(Number.isInteger(up), `${n}/${of} of a beat gives a whole value`).toBe(true);
  return up <= 255 ? { red: up, blue: 0 } : { red: 510 - up, blue: up - 255 };
}

/** The frames of the output from the start of the chase to the part of the beat `n` of `of`, at `bpm` beats a minute. */
function framesAfter(bpm: number, n: number, of: number) {
  const count = (n * 3600) / (of * bpm);
  expect(Number.isInteger(count), `${n}/${of} of a beat at ${bpm} is a whole number of frames`).toBe(true);
  return count;
}

/** The channels of the Strobe that a colour of the chase sets. Red and Blue at 0 show as 0, as the debug mode shows them. */
const strobe = ({ red, blue }: { red: number; blue: number }): Lit => ({ [`1/${RED}`]: red, [`1/${RED + 1}`]: 0, [`1/${BLUE}`]: blue });

/** The channels of `lit` that are not 0. */
const nonZero = (lit: Lit): Lit => Object.fromEntries(Object.entries(lit).filter(([, value]) => value !== 0));

/** The debug mode of the output (Q50): each channel of universe 1 that is not 0. */
async function litAt(engine: string): Promise<Lit> {
  const { first, bytes } = await sent(engine, OUTPUT);
  expect({ first, full: bytes.length >= 512 }).toEqual({ first: 1, full: true });
  return litOf(bytes);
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

/** The operator presses the button of the chase: it starts, or it stops. */
async function pressChase(desk: Desk, on: boolean) {
  await useLayout(desk.page, "Show");
  const button = stack(desk.page, CHASE);
  await operate(desk, () => button.click());
  await expect(button).toHaveAttribute("aria-pressed", String(on));
}

/** Advances the engine time to the middle of the frame that comes `count` frames after the frame `first` of the output, so that it is the last frame of the output. */
async function toFrame({ clock, output }: Desk, first: number, count: number) {
  await clock.now();
  await clock.advance(Math.floor(timeOf(output()[first]) + (count + 0.5) * FRAME_MS - (await clock.now())));
}

/**
 * Starts the chase, and reads the output after each part of a beat in `reads`: the last frame in the frame log of the device, the debug mode of the engine and the debug mode in the UI.
 * Each reading gives the colour of the chase at that part of a beat, with no other channel changed. Then it stops the chase: the output goes back to what it was before.
 */
async function playChase(desk: Desk, bpm: number, reads: Array<[number, number]>) {
  const { page, engine, clock, output, debug } = desk;
  await useLayout(page, "Outputs");
  await clock.now();
  const rest = await litAt(engine);
  const first = output().length;
  await pressChase(desk, true);
  for (const [n, of] of reads) {
    const count = framesAfter(bpm, n, of);
    await toFrame(desk, first, count);
    const run = output().slice(first);
    const colour = colourAfter(n, of);
    const why = `${n}/${of} of a beat after the start of the chase at ${bpm} beats a minute`;
    expect(run.length - 1, `the last frame is ${why}`).toBe(count);
    expect(changes(rest, litOf(run[0].channels)), "the chase starts dark").toEqual({});
    expect(changes(rest, litOf(run.at(-1)!.channels)), `the frame of ${why}`).toEqual(nonZero(strobe(colour)));
    expect(changes(rest, await litAt(engine)), `the debug mode of the engine at ${why}`).toEqual(nonZero(strobe(colour)));
    await inLayout(page, "Outputs", () => expectShown(debug, strobe(colour)));
  }
  await pressChase(desk, false);
  await clock.advance(await framePeriod(engine));
  expect(changes(rest, await litAt(engine)), "the output goes back to rest when the chase stops").toEqual({});
}

/** The Red values of the frames from index `from` of `run` to the end. */
const redOf = (run: Frame[], from = 0) => run.slice(from).map((frame) => frame.channels[RED - 1]);

/** How far Red goes up in 1 frame at `bpm` beats a minute: 255 in a half beat of 1800 / bpm frames. The output rounds each value, so a step is one of the 2 whole numbers beside it. */
const stepsAt = (bpm: number) => new Set([Math.floor((510 * bpm) / 3600), Math.ceil((510 * bpm) / 3600)]);

/** The increase of Red between each 2 frames that follow each other in `reds`. */
const stepsOf = (reds: number[]) => new Set(reds.slice(1).map((value, at) => value - reds[at]));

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

test("type a BPM from 30 to 300 in Execute, or tap the beat: a running chase goes faster or slower at the DMX output, with the same colour after the same part of a beat. The show file keeps the BPM, and after the desk opens it the same chase gives the same output. A Tap in a free cell of Execute shows the tempo in charge and sets the tempo as the Tap below the grid does, also after the desk opens the show file again. The tempo is the average of the last 8 taps of a series, and a clearly different tap starts a new series. The Beat marks beside each Tap go on by 1 with each tap and with each beat", { tag: ["@TEMPO-TAP", "@CELL-TAP-TEMPO", "@EXECUTE-LOOK", "@EXECUTE-FILL", "@TEMPO-LIVE", "@TAP-AVERAGE", "@BEAT-MARKS", "@UNDO"] }, async ({ page, engine, network, frames: allFrames, clock, reopen }, testInfo) => {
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

  // The operator records the chase on the Strobe: its 2 cues Red and Blue take 1 beat.
  await recordBeatChase(page, "Strobe", CHASE, ["Red", "Blue"]);
  expect(await litAt(engine)).toEqual({ "1/21": 5 });

  // Execute shows the engine tempo in the field Tempo, and has the button Tap next to it.
  const { tempo } = await tempoControls(desk);
  await expect(tempo).toHaveValue(String(START_TEMPO));

  // The operator types a BPM and the chase follows it. After a sixth, a half and two thirds of a beat the chase has the same colour at each tempo, and each tempo takes its own time:
  // at 120 it takes 5, 15 and 20 frames, at 300 it takes 2, 6 and 8 frames, at 30 it takes 20, 60 and 80 frames. 30 and 300 are the ends of the range.
  for (const bpm of [120, 300, 30]) {
    const field = await typeTempo(desk, bpm);
    await expect(field).toHaveValue(String(bpm));
    await playChase(desk, bpm, [[1, 6], [3, 6], [4, 6]]);
  }

  // A BPM outside the range 30 to 300 does not make the chase faster than 300 or slower than 30: the tempo stays at 120, or the desk takes the end of the range.
  // After 4 frames at 120 the chase has Red 68. At 300 it has gone further, at 30 it has not gone as far.
  await typeTempo(desk, 120);
  const span = framesAfter(120, 2, 15);
  const unchanged = nonZero(strobe(colourAfter(2, 15)));
  for (const [typed, end] of [[301, 300], [29, 30]] as const) {
    await typeTempo(desk, typed);
    await useLayout(page, "Outputs");
    await clock.now();
    const rest = await litAt(engine);
    const first = output().length;
    await pressChase(desk, true);
    await toFrame(desk, first, span);
    const run = output().slice(first);
    const got = changes(rest, litOf(run.at(-1)!.channels));
    // The same count of frames after the start of the chase as in the other cases, so each tempo gives its own colour.
    expect(run.length - 1, `the last frame is ${span} frames after the start`).toBe(span);
    const clamped = nonZero(strobe(colourAfter(span * end, 3600)));
    expect([unchanged, clamped], `${typed} beats a minute gives 120 or ${end}`).toContainEqual(got);
    await pressChase(desk, false);
    await clock.advance(await framePeriod(engine));
    await typeTempo(desk, 120);
  }

  // A running chase changes its speed when the operator types a new BPM: Red goes up 4 or 5 in each frame at 30, and 8 or 9 in each frame at 60.
  await typeTempo(desk, 30);
  await useLayout(page, "Outputs");
  await clock.now();
  const slow = output().length;
  await pressChase(desk, true);
  await toFrame(desk, slow, framesAfter(30, 1, 6));
  const before = output().length;
  expect(stepsOf(redOf(output().slice(slow))), "Red goes up by the same step in each frame at 30 beats a minute").toEqual(stepsAt(30));
  await typeTempo(desk, 60);
  await clock.now();
  const after = output().length;
  await clock.advance(Math.floor((framesAfter(60, 1, 6) + 0.5) * FRAME_MS));
  const run = output().slice(slow);
  expect(stepsOf(redOf(run, after - slow)), "Red goes up by twice the step in each frame at 60 beats a minute").toEqual(stepsAt(60));
  expect(stepsOf(redOf(run.slice(0, before - slow))), "the frames before the typing keep their step").toEqual(stepsAt(30));
  expect(await litAt(engine), "the debug mode shows the last frame of the chase").toEqual(litOf(run.at(-1)!.channels));
  await pressChase(desk, false);
  await clock.advance(await framePeriod(engine));

  // The tempo is 60. The operator saves the show with "Save as…". The desk opens a copy in a new engine, after the engine before it stops its outputs.
  const saved = testInfo.outputPath("tempo.bossylights");
  await saveAs(page, saved);
  await afterFile(saved, () => existsSync(saved) && readFileSync(saved, "utf8").includes(`"Cue stack ${CHASE}"`)).toBe(true);
  const copy = testInfo.outputPath("tempo-opened.bossylights");
  copyFileSync(saved, copy);
  const again = await reopen(copy);
  await page.goto(`/?engine=ws://${again.engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  await recordCommands(page);
  const opened: Desk = { page, engine: again.engine, clock: again.clock, output, debug: await debugOf(page, to) };

  // The field Tempo shows 60 and not the start tempo, and the same chase gives the same output as before the save: Red 85 after a sixth of a beat, which takes 10 frames, then Red 255, then Red 170 and Blue 85.
  const { tempo: kept } = await tempoControls(opened);
  await expect(kept).toHaveValue("60");
  await playChase(opened, 60, [[1, 6], [3, 6], [4, 6]]);

  // The operator taps the beat twice. The last event before the first tap is a command, so the first tap comes on a frame. The second tap comes 400 ms of engine time after the frame of the first,
  // so the taps are 25 frames apart: 416.67 ms, which is 144 beats a minute. The field Tempo shows it, and a chase that starts now has a beat of 25 frames:
  // after a fifth of a beat (5 frames) it has Red 102, after two fifths (10 frames) Red 204, after three fifths (15 frames) Red 204 and Blue 51.
  const { tap, tempo: tapped } = await tempoControls(opened);
  expect(await send(opened.engine, "ReleaseChannels")).toBe("Accepted");
  // Each tap is one command, and a command takes one frame. Another command in a tap would make the interval of the taps longer than 25 frames.
  expect(await operate(opened, () => tap.click()), "a press on Tap sends one tap").toEqual(["TapTempo"]);
  await opened.clock.advance(TAP_GAP_MS);
  expect(await operate(opened, () => tap.click()), "a press on Tap sends one tap").toEqual(["TapTempo"]);
  await afterEngine(async () => Number(await tapped.inputValue())).toBeCloseTo(144, 0);
  await playChase(opened, 144, [[1, 5], [2, 5], [3, 5]]);

  // CELL-TAP-TEMPO: the operator presses the free cell on column 2, row 1 of Execute, beside the button of the chase, then "Tap tempo" in the list "Control in this cell". The cell holds a Tap, and it shows 144: the tempo in charge from the taps.
  const cell = await putTapTempo(page, 2, 1);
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
  await playChase(opened, 144, [[1, 5], [2, 5], [3, 5]]);

  // The operator saves the show with "Save as…" while the tapped 144 is in charge: the file keeps the tempo of the number, 60, and not the tapped 144, and it keeps the cell.
  const savedCell = testInfo.outputPath("tempo-cell.bossylights");
  await saveAs(page, savedCell);
  await afterFile(savedCell, () => existsSync(savedCell) && readFileSync(savedCell, "utf8").includes(`"Cue stack ${CHASE}"`)).toBe(true);
  const copyCell = testInfo.outputPath("tempo-cell-opened.bossylights");
  copyFileSync(savedCell, copyCell);
  const last = await reopen(copyCell);
  await page.goto(`/?engine=ws://${last.engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  await recordCommands(page);
  const reopened: Desk = { page, engine: last.engine, clock: last.clock, output, debug: await debugOf(page, to) };

  // After the desk opens the file, the cell holds the Tap and shows 60, and the field shows 60. The same chase gives the same output as before the save.
  const { tempo: kept2 } = await tempoControls(reopened);
  const cellAgain = cellOf(page, 2, 1);
  await expect(cellAgain.getByRole("button", { name: "Tap", exact: true })).toHaveCount(1);
  await shows(cellAgain, 60);
  await expect(kept2).toHaveValue("60");
  await playChase(reopened, 60, [[1, 6], [3, 6], [4, 6]]);

  // The Tap in the cell sets 144 again: the cell and the field show it, and the chase runs at 144.
  await tempoControls(reopened);
  await tapTwice(reopened, cellAgain.getByRole("button", { name: "Tap", exact: true }));
  await expect(kept2).toHaveValue("144");
  await shows(cellAgain, 144);
  await playChase(reopened, 144, [[1, 5], [2, 5], [3, 5]]);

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

  // TAP-AVERAGE: a typed tempo ends the taps. A new series has the gaps 25, 25 and 22 frames: the last tap is early. The tempo is the average, 24 frames or 150, and not the 164 of the last gap: it stays nearer to 144. The chase has a beat of 24 frames.
  await typeTempo(reopened, 60);
  await tapFirst(reopened, againTap);
  await readMark();
  await tapSeries(againTap, [25, 25, 22]);
  await expect(kept2).toHaveValue("150");
  await shows(cellAgain, 150);
  await playChase(reopened, 150, [[1, 6], [3, 6], [4, 6]]);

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

  // The series goes on, with a late tap in it. The last 8 taps have 7 gaps of 25 frames, so the tempo is 144. With one more tap it is 142, and with all the taps of the series it is 139. The chase has a beat of 25 frames.
  await tapSeries(panelTap, [28, 25, 28, 25, 25, 25, 25, 25, 25, 25]);
  await expect(kept2).toHaveValue("144");
  await shows(cellAgain, 144);
  await playChase(reopened, 144, [[1, 5], [2, 5], [3, 5]]);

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
