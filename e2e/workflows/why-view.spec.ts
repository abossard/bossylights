import { EventEmitter } from "node:events";
import { expect } from "../engine";
import type { Locator, Page } from "@playwright/test";
import { createSocket } from "node:dgram";
import { isDeepStrictEqual } from "node:util";
import { framePeriod, send, sent } from "../api";
import { expectFade, timeOf, type Checked, type Recording } from "../checks";
import type { Frame } from "../frames";
import { litOf, type Lit } from "../delta";
import { barControls, expectDeskEdge, expectHeldFaders, expectPinkText, expectRedButton, programmerOf, setChannels, showAttribute, showFader, useLayout } from "../layout";
import { RIGS, showUniverse, test, type Rig } from "../rigs";
import { afterAnswered, afterEmitted, afterEngine } from "../settled";
import { expectMasters, expectPast, expectSources, HOME_ALONE, HOME_BELOW, pressChannel, REASON, starting, type Source, type Started } from "../why";

const OUTPUT = 12;

/** The output of the garage rig (Q58) at rest: only the colour macro of the Mover, 5 at 1/21. */
const REST: Lit = RIGS.garage.rest;
/** The text of Why while no channel is selected (A 28). */
const NO_CHANNEL = "Select a channel on the universe grid.";
/** The texts of Why when the programmer gives the channel its value, and when no cue stack and no programmer value does (A 109). */
const PROGRAMMER_LINE = "The programmer gives this channel its value.";
const HOME_LINE = "No cue stack and no programmer value controls this channel.";
// The comments name the fixtures and the channels of the garage rig. On the theatre rig the Mover is the head of the rig, the UV wash its dimmer, and the Strobe its light with colour and no dimmer.

/**
 * The output of WHY-CHANNEL on `rig`.
 * The UV wash of the garage rig has its dimmer at 1/27: 50% gives 128. The UV wash at full, 255 at 1/27, and the Mover at full: its intensity sets its two dimmer channels, Spot at 1/6 and Wash at 1/14.
 * The High cue stack has control of the UV wash at 50%, 128 at 1/27. It does not set the Mover, so the Normal cue stack keeps it at full.
 * The Strobe has Red at 1/81 and no dimmer channel, so Red 50% goes to the output unchanged (A 19): 128 at 1/81. At Red 100% it has 255 at 1/81.
 * The colour palette Orange on the Strobe, Red 100% and Green 60%: 255 at 1/81 and 153 at 1/82.
 * The position palette Drums on the Mover, 500° pan and 150° tilt (A 9): 60681 (237, 9) at 1/1 and 1/2, and 51738 (202, 26) at 1/3 and 1/4. The Strobe has Red 50% of Cue stack 3 again.
 * The Mover at Drums, and the Strobe at Orange again from the programmer and then from Cue stack 7: 255 at 1/81 and 153 at 1/82.
 */
const litsOf = ({ rest, head, dimmer, bare }: Rig) => {
  const UV_HALF: Lit = { ...rest, ...dimmer.half };
  const ALL_FULL: Lit = { ...rest, ...head.full, ...dimmer.full };
  const HIGH_OVER_NORMAL: Lit = { ...ALL_FULL, ...dimmer.half };
  const STROBE_HALF: Lit = { ...HIGH_OVER_NORMAL, ...bare.mix(128, 0, 0) };
  const STROBE_FULL: Lit = { ...HIGH_OVER_NORMAL, ...bare.mix(255, 0, 0) };
  const orange = bare.mix(255, 153, 0);
  const STROBE_ORANGE: Lit = { ...STROBE_HALF, ...orange };
  const MOVER_DRUMS: Lit = { ...STROBE_HALF, ...head.aim.drums };
  return { REST: rest, UV_HALF, ALL_FULL, HIGH_OVER_NORMAL, STROBE_HALF, STROBE_FULL, STROBE_ORANGE, MOVER_DRUMS, DRUMS_ORANGE: { ...MOVER_DRUMS, ...orange } as Lit };
};

/** The debug mode of the output (Q50): each channel that is not 0, and whether the output sent the universes of the rig. */
async function litAt(engine: string, universes = RIGS.garage.universes) {
  const { first, bytes } = await sent(engine, OUTPUT);
  return { first, full: bytes.length === universes.count * 512, lit: litOf(first, bytes) };
}

/** Checks the debug mode in the UI: each channel of `lit` with its value, and no other channel that is not 0. */
async function expectLit(debug: Locator, lit: Lit) {
  await useLayout(debug.page(), "Outputs");
  await expect(debug.locator("[data-channel]")).toHaveCount(Object.keys(lit).length);
  for (const [channel, value] of Object.entries(lit)) await expect(debug.locator(`[data-channel="${channel}"]`)).toHaveAttribute("data-value", String(value));
}

/** Checks the output at `engine` and the debug mode in the UI: `lit`. */
async function expectOutput(engine: string, debug: Locator, lit: Lit, universes = RIGS.garage.universes) {
  await afterEngine(() => litAt(engine, universes)).toEqual({ first: universes.first, full: true, lit });
  await expectLit(debug, lit);
}

/** Moves the fader `name` of the programmer to `to`: End, then PageDown in steps of 10. Each step waits for the value that the programmer holds. */
async function faderTo(programmer: Locator, name: string, to: number) {
  await showFader(programmer.page(), name);
  const fader = programmer.getByRole("slider", { name, exact: true });
  const most = Number(await fader.getAttribute("aria-valuemax"));
  await fader.focus();
  await fader.press("End");
  await expect(fader).toHaveAttribute("aria-valuenow", String(most));
  for (let at = most - 10; at >= to; at -= 10) {
    await fader.press("PageDown");
    await expect(fader).toHaveAttribute("aria-valuenow", String(at));
  }
}

/** Presses the toggle button `button` and checks that it is then `pressed`. */
async function toggle(button: Locator, pressed: boolean) {
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", String(pressed));
}

/** Sets the Grand Master in the bar to `percent`: End, then PageDown in steps of 10. */
async function grandMasterTo(page: Page, percent: number) {
  const fader = (await barControls(page)).getByRole("slider", { name: "Grand Master", exact: true });
  await fader.focus();
  await fader.press("End");
  for (let at = 100; at > percent; at -= 10) await fader.press("PageDown");
  await expect(fader).toHaveAttribute("aria-valuenow", String(percent));
}

/** Presses Blackout in the bar and checks that it is then `on`. */
async function blackout(page: Page, on: boolean) {
  const button = (await barControls(page)).getByRole("button", { name: /^Blackout/ });
  await button.click();
  await expect(button).toHaveAccessibleName(on ? "Blackout on" : "Blackout");
}

/** The line of Why for Cue 1 of Cue stack `stack`, which the operator started by hand at `started`. */
const stackLine = (stack: number, reason: string, started: Started, cue = 1): Source => ({ source: `Cue stack ${stack}, Cue ${cue}`, reason, started, by: "hand" });
/** The line of Why for the programmer, which holds the channel from `started` on. */
const programmerLine = (started: Started): Source => ({ source: "Programmer", reason: REASON.programmer.wins, started, by: "hand" });
/** A time of more than 12 s: each source that stays gets it on its time. */
const LATER = 12_100;
/** Longer than the time of the graph in Why, and longer than one part of it, 250 ms: the graph asks for its values once in each part. */
const [GRAPH_TIME, GRAPH_PART] = [60_500, 300];

/** Turns on the debug mode of the DDP output to `to` in the output list. */
async function debugOf(page: Page, to: string) {
  await useLayout(page, "Outputs");
  const line = page.getByTestId("outputs").getByRole("listitem").filter({ hasText: `DDP to ${to}` });
  await line.getByRole("button", { name: "Debug" }).click();
  const debug = line.getByTestId(`debug-${OUTPUT}`);
  await expect(debug).toHaveCount(1);
  return debug;
}

/** In the programmer, presses the button of each fixture of `fixtures`, moves the fader `fader` to `percent` and presses Record. Before Record the output sends `lit`. */
async function recordCue(page: Page, engine: string, debug: Locator, fixtures: string[], fader: string, percent: number, lit: Lit, universes = RIGS.garage.universes) {
  await useLayout(page, "Programmer");
  const programmer = programmerOf(page);
  const buttons = fixtures.map((fixture) => programmer.getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: fixture, exact: true }));
  for (const button of buttons) await toggle(button, true);
  await faderTo(programmer, fader, percent);
  await expectOutput(engine, debug, lit, universes);
  await useLayout(page, "Programmer");
  await programmer.getByRole("button", { name: "Record", exact: true }).click();
  for (const button of buttons) await expect(button).toHaveAttribute("aria-pressed", "false");
}

/** Selects `level` in the choice "Priority level" of the options of a cue stack, and checks that only `level` is selected. */
async function priorityLevel(options: Locator, level: "Low" | "Normal" | "High") {
  const choice = options.getByRole("radiogroup", { name: "Priority level", exact: true });
  await choice.getByRole("radio", { name: level, exact: true }).click();
  for (const each of ["Low", "Normal", "High"]) await expect(choice.getByRole("radio", { name: each, exact: true })).toHaveAttribute("aria-checked", String(each === level));
}

/**
 * The lines of the Why view (A 28): the channel, its fixture, and the playback, the cue stack and the cue that give the channel its value at the output.
 * The line "Palette" names the palette that the cue refers to for the channel (A 29).
 */
type Why = { Channel: string; Fixture: string; Playback: string; "Cue stack": string; Cue: string; Palette?: string };

/** Checks each line of the Why view: the element with the label of the line has the text of the line. With no palette in `lines`, the view has no line "Palette". */
async function expectWhy(why: Locator, lines: Why) {
  await useLayout(why.page(), "Patch");
  for (const [label, text] of Object.entries(lines)) await expect(why.getByLabel(label, { exact: true })).toHaveText(text);
  if (lines.Palette === undefined) await expect(why.getByLabel("Palette", { exact: true })).toHaveCount(0);
}

/** Checks the Used by list of the palette `palette` (A 30): one line for each cue that refers to the palette, in the order of `lines`. */
async function expectUsedBy(page: Page, palette: string, lines: string[]) {
  await useLayout(page, "Programmer");
  const usedBy = page.getByRole("region", { name: `Used by ${palette}`, exact: true });
  await expect(usedBy).toHaveCount(1);
  await expect(usedBy.getByRole("listitem")).toHaveText(lines);
}

/** Moves the fader `fader` in degrees to `to`: Home, then PageUp in steps of 10, or End, then PageDown in steps of 10, from the nearer end. Each step waits for the value that the engine holds. */
async function degreesTo(fader: Locator, to: number) {
  await useLayout(fader.page(), "Programmer");
  const most = Number(await fader.getAttribute("aria-valuemax"));
  const up = to <= most / 2;
  await fader.focus();
  await fader.press(up ? "Home" : "End");
  await expect(fader).toHaveAttribute("aria-valuenow", String(up ? 0 : most));
  for (let at = up ? 10 : most - 10; up ? at <= to : at >= to; at += up ? 10 : -10) {
    await fader.press(up ? "PageUp" : "PageDown");
    await expect(fader).toHaveAttribute("aria-valuenow", String(at));
  }
}

// WHY-CHANNEL (M1): the Why view shows the chain that gives one channel its value: playback, cue stack, cue (M1). The palette is in WHY-PALETTE.
// The operator selects a channel of a fixture on the universe grid of the Patch and presses "Why". The Why view names the playback, the cue stack and the cue
// that give the channel its DMX value at the output. The test reads the same moment at the output in the debug mode (Q50).
// The operator records cue stacks in the programmer, as in CUE-RECORD: Cue stack 1 is the UV wash at 50%, Cue stack 2 is the UV wash and the Mover at full.
// When two cue stacks set the channel, the Why view names the cue stack that has control at the output:
// - On one level, the cue stack that started last with the higher intensity (Q24, M17). The test starts the higher intensity last, so HTP and LTP give the same result.
// - The cue stack on the level High, also with a lower intensity and an earlier start (M15). PRIORITY-HIGH sets the level in "Cue stack options" (A 27).
// - On one level, the latest cue stack for colour, also with a lower value (Q24, M17): Cue stack 3 is the Strobe at Red 50%, Cue stack 4 at Red 100%.
// The Why view is for one channel, not for one fixture: the Mover gets its intensity from the Normal cue stack while the High cue stack has control of the UV wash.
// The playback is the button in its cell of Execute (A 22). The operator moves the button of Cue stack 2 to column 3, row 2 (A 23), and Cue stack 3 then gets
// the free cell column 2, row 1, so the Why view must name the real cell of the button.
// WHY-SOURCES: below these lines the view has the list "Sources": each source that can give the channel its value now, with the one in control first, then the home value. Each line has the source, why it wins or loses,
// how long it is on, and "By hand". A new value of the programmer on a channel that it holds does not start its time again. The list "Masters" has each master that the channel follows, with the value before and after it:
// the last value is the byte at the DMX output.
// The decision for a missing decision, which the build agent adds to DECISIONS.md. The glossary has each word of the Why view, so it gets no new term.
// (A 28) A press on a cell of a fixture on the universe grid also selects the channel of that cell, because the grid has one cell for each channel.
// The view "Why" shows the selected channel: the region "Why". The view has the lines "Channel", "Fixture",
// "Playback", "Cue stack" and "Cue", for example "1/27", "UV wash", "Button in column 1, row 1", "Cue stack 1" and "Cue 1". The element of each line
// has the label of the line, for example with aria-label, and its text is the value. A cue has the name "Cue" and its number in its cue stack.
// The lines name the cue stack that has control of the channel at the output now: first by priority level, then by HTP or LTP. The view follows the output live,
// and a press on another cell shows that channel.
// PROGRAMMER-PINK (owner, 2026-12-14; desk layout round 3, A 109): the line of Why for the programmer is pink, and no other line of Why is pink. Release takes the pink away: the Why view names the cue stack again,
// and the output is the same as before the programmer held the colour.
// WHY-PANE (owner, 2026-12-14; desk layout round 3): Why is a view of its own in the layout Patch, at the right of the Patch (A 105). The Patch has no toggle button "Why": the view shows with no press, and it asks for a channel until the operator presses a cell.
// WHY-PALETTE (M1): the Why view also names the palette that gives the channel its value. The operator stores the colour palette Orange from the Strobe and
// the position palette Drums from the Mover, as in PALETTE-COLOUR and PALETTE-POSITION. A press on the palette button and Record give a cue that refers to the palette (Q21).
// The Why view names Orange for the red and the green channel of the Strobe, and Drums for the pan and the tilt of the Mover. A channel that gets its own value
// from the cue has no palette: the dimmer of the Mover in Cue stack 2, and the Strobe in Cue stack 3 after a stop of the palette cue stack.
// The decision for a missing decision, in DECISIONS.md:
// (A 29) The Why view has the line "Palette" after the line "Cue" only when the cue refers to a palette for the channel. Its text is the name of the palette,
// for example "Orange". When the cue holds its own value for the channel, the view has no line "Palette".
// PALETTE-USED-BY (M1): each palette shows its Used by list, all cues and cue stacks that refer to it. Record and Remove change the list.
// The decisions for the missing decisions, in DECISIONS.md. The glossary gets the term "Remove".
// (A 30) The programmer has the toggle button "Used by", as "Cue stack options" (A 27). Press it, then a palette button: the region "Used by Orange" shows
// the list of the palette Orange, and the press does not apply the palette. The list has one list item for each cue that refers to the palette, for example
// "Cue stack 5, Cue 1", in the order of the cue stacks. The programmer is not in the list. The list follows the show live. Press "Used by" again to close it.
// (A 31) Execute has the toggle button "Remove", as the REMOVE key of MagicQ. Press Remove, then the button of a cue stack: the desk removes the cue stack and
// its cue, and the cell is free. When the cue stack runs, its channels go to the value below at once. After the press, Remove is not pressed.
test("select a channel of a fixture on the universe grid and press Why: the Why view shows the playback, the cue stack and the cue that give the channel its DMX value. When two cue stacks set the channel, it shows the cue stack that has control at the output: the latest with the higher intensity, the High cue stack, and the latest for colour. When the cue refers to a colour palette or a position palette, it also names the palette. Each palette shows its Used by list, and Record and Remove change it", { tag: ["@WHY-CHANNEL", "@WHY-PALETTE", "@PALETTE-USED-BY", "@WHY-PANE", "@TOOL-EDGE", "@PROGRAMMER-PINK", "@THEATRE-RIG", "@BOTH-RIGS", "@WHY-SOURCES"] }, async ({ page, engine: ENGINE, rig, clock }) => {
  const { head, dimmer, bare, universes } = rig;
  const { REST, UV_HALF, ALL_FULL, HIGH_OVER_NORMAL, STROBE_HALF, STROBE_FULL, STROBE_ORANGE, MOVER_DRUMS, DRUMS_ORANGE } = litsOf(rig);
  // The channels that the test presses: on the garage rig 1/27, the second dimmer channel 1/14 of the Mover, and red and green of the Strobe at 1/81 and 1/82.
  const [uvChannel] = Object.keys(dimmer.full);
  const [, washChannel] = Object.keys(head.full);
  const [redChannel, greenChannel] = Object.keys(bare.mix(255, 255, 0));
  test.slow();
  const udp = createSocket("udp4");
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const to = `127.0.0.1:${udp.address().port}`;
  try {
    await page.goto(`/?engine=ws://${ENGINE}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");

    // The output of OUT-DDP, set before the item, in debug mode. The output is at rest.
    expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes, rate: null } })).toBe("Accepted");
    const debug = await debugOf(page, to);
    await expectOutput(ENGINE, debug, REST, universes);

    const execute = page.getByRole("region", { name: "Execute", exact: true });
    const grid = execute.getByRole("grid");
    const buttonOf = (name: string) => grid.getByRole("button", { name: new RegExp(`^${name}\\b`) });
    const cellOf = (column: number, row: number) => grid.getByRole("gridcell", { name: `Column ${column}, row ${row}`, exact: true });
    const patch = page.getByRole("region", { name: "Patch" });
    // The cell of `channel` on the universe grid of the Patch, which then shows its universe.
    const channelOf = async (channel: string) => {
      const universe = Number(channel.split("/")[0]);
      await useLayout(page, "Patch");
      await showUniverse(patch, universe);
      return patch.getByRole("grid", { name: `Universe ${universe}`, exact: true }).getByRole("gridcell", { name: channel, exact: true });
    };
    const whyButton = patch.getByRole("button", { name: "Why", exact: true });
    const why = page.getByRole("region", { name: "Why", exact: true });

    // Record the UV wash at 50%: Cue stack 1, with its button on column 1, row 1 (A 22). It runs, and the output sends 128 at 1/27.
    const firstOn = await starting(clock, () => recordCue(page, ENGINE, debug, [dimmer.name], "Intensity", 50, UV_HALF, universes));
    const first = buttonOf("Cue stack 1");
    await useLayout(page, "Show");
    await expect(cellOf(1, 1).getByRole("button", { name: /^Cue stack 1\b/ })).toHaveCount(1);
    await expect(first).toHaveAttribute("aria-pressed", "true");
    await expectOutput(ENGINE, debug, UV_HALF, universes);

    // The Patch has no button Why (WHY-PANE): the Why view shows at the right of the Patch with no press, and it asks for a channel. It is not inside the Patch.
    await useLayout(page, "Patch");
    await expect(whyButton, "the Patch has no button Why: Why is a view of its own").toHaveCount(0);
    await expect(why).toHaveCount(1);
    await expect(why).toContainText(NO_CHANNEL);
    await expect(patch.getByRole("region", { name: "Why", exact: true }), "Why is not inside the Patch").toHaveCount(0);

    // Press the cell 1/27 of the UV wash on the universe grid: it selects the UV wash and its channel 1/27 (A 7, A 28).
    const uvDimmer = await channelOf(uvChannel);
    await expect(uvDimmer).toHaveAttribute("data-fixture", dimmer.name);
    await uvDimmer.click();
    await expect(uvDimmer).toHaveAttribute("aria-selected", "true");

    // The Why view shows that the button on column 1, row 1 plays Cue 1 of Cue stack 1, which gives 1/27 its value. The output does not change.
    await expect(why).toHaveCount(1);
    await expectWhy(why, { Channel: uvChannel, Fixture: dimmer.name, Playback: "Button in column 1, row 1", "Cue stack": "Cue stack 1", Cue: "Cue 1" });
    await expectOutput(ENGINE, debug, UV_HALF, universes);
    // WHY-SOURCES: Cue stack 1 is the only source above the home value. The Grand Master at 100% changes nothing.
    const uvByte = async () => (await litAt(ENGINE, universes)).lit[uvChannel] ?? 0;
    await expectSources(page, clock, dimmer.channel, [stackLine(1, REASON.only.wins, firstOn), HOME_BELOW]);
    await expectMasters(page, [{ name: "Grand Master", percent: 100, values: [128, 128] }], uvByte);
    // At the first press the graph has the past of the channel: 0 at rest, the fader at 100%, and now 50%.
    await expectPast(page, clock, { lowest: 0, highest: 255, now: 128 });
    // PROGRAMMER-PINK: the lines of a cue stack are not pink.
    await useLayout(page, "Patch");
    await expectPinkText(why.getByLabel("Cue stack", { exact: true }), false, "the line Cue stack of Why");

    // Record the UV wash and the Mover at full: Cue stack 2, with its button on column 2, row 1. Cue stack 1 still runs, so two cue stacks set 1/27.
    // Cue stack 2 started last with the higher intensity, so it has control (Q24, M17): 255 at 1/27, 1/6 and 1/14. The Why view follows the output (A 28).
    await clock.advance(LATER);
    const secondOn = await starting(clock, () => recordCue(page, ENGINE, debug, [dimmer.name, head.name], "Intensity", 100, ALL_FULL, universes));
    const second = buttonOf("Cue stack 2");
    await useLayout(page, "Show");
    await expect(cellOf(2, 1).getByRole("button", { name: /^Cue stack 2\b/ })).toHaveCount(1);
    await expect(second).toHaveAttribute("aria-pressed", "true");
    await expect(first).toHaveAttribute("aria-pressed", "true");
    await expectOutput(ENGINE, debug, ALL_FULL, universes);
    await expectWhy(why, { Channel: uvChannel, Fixture: dimmer.name, Playback: "Button in column 2, row 1", "Cue stack": "Cue stack 2", Cue: "Cue 1" });

    // WHY-SOURCES: Cue stack 2 has the highest value, so it is first. 12 s later each of the 2 cue stacks has 12 s more.
    for (const later of [0, LATER]) {
      if (later > 0) await clock.advance(later);
      await expectSources(page, clock, dimmer.channel, [stackLine(2, REASON.highest.wins, secondOn), stackLine(1, REASON.highest.loses, firstOn), HOME_BELOW]);
    }
    // The graph has the last 12 s at full. A press on a channel of the Mover shows the graph of that channel at once, with its past.
    const full = { lowest: 255, highest: 255 };
    await expectPast(page, clock, { lowest: 0, highest: 255, now: 255 }, full);
    await pressChannel(page, washChannel);
    await expectPast(page, clock, { lowest: 0, highest: 255, now: 255 }, full);
    await pressChannel(page, uvChannel);
    // The Grand Master at 50%, then Blackout: each has the value before and after it, and the last value is the byte at the output.
    await grandMasterTo(page, 50);
    await expectOutput(ENGINE, debug, { ...REST, ...head.under(128), ...dimmer.under(128) }, universes);
    await expectMasters(page, [{ name: "Grand Master", percent: 50, values: [255, 128] }], uvByte);
    await blackout(page, true);
    await expectOutput(ENGINE, debug, rig.dark, universes);
    await expectMasters(page, [{ name: "Grand Master", percent: 50, values: [255, 128] }, { name: "Blackout", values: [128, 0] }], uvByte);
    await blackout(page, false);
    await grandMasterTo(page, 100);
    await expectOutput(ENGINE, debug, ALL_FULL, universes);
    await expectMasters(page, [{ name: "Grand Master", percent: 100, values: [255, 255] }], uvByte);

    // After more than 60 s at full, the graph has no other value.
    await clock.advance(GRAPH_TIME);
    await expectPast(page, clock, { ...full, now: 255 });

    // Stop Cue stack 2: Cue stack 1 gets control of 1/27 again, 128. The Why view names Cue stack 1 with no new press on Why.
    await useLayout(page, "Show");
    await toggle(second, false);
    await expectOutput(ENGINE, debug, UV_HALF, universes);
    await expectWhy(why, { Channel: uvChannel, Fixture: dimmer.name, Playback: "Button in column 1, row 1", "Cue stack": "Cue stack 1", Cue: "Cue 1" });
    await expectSources(page, clock, dimmer.channel, [stackLine(1, REASON.only.wins, firstOn), HOME_BELOW]);

    // Start Cue stack 2 again: it is the latest with the higher intensity, 255 at 1/27. The Why view names Cue stack 2.
    await useLayout(page, "Show");
    const secondAgain = await starting(clock, () => toggle(second, true));
    await expectOutput(ENGINE, debug, ALL_FULL, universes);
    await expectWhy(why, { Channel: uvChannel, Fixture: dimmer.name, Playback: "Button in column 2, row 1", "Cue stack": "Cue stack 2", Cue: "Cue 1" });
    await expectSources(page, clock, dimmer.channel, [stackLine(2, REASON.highest.wins, secondAgain), stackLine(1, REASON.highest.loses, firstOn), HOME_BELOW]);
    // The graph has the short time at 50% between the 2 presses.
    await clock.advance(GRAPH_PART);
    const dip = { lowest: 128, highest: 255 };
    await expectPast(page, clock, { ...dip, now: 255 }, dip);

    // Stop both cue stacks: the output is at rest.
    await useLayout(page, "Show");
    await toggle(first, false);
    await toggle(second, false);
    await expectOutput(ENGINE, debug, REST, universes);

    // PROGRAMMER-PINK: no cue stack and no programmer value controls 1/27 now, so Why gives its home line, and it is not pink.
    await useLayout(page, "Patch");
    await expect(why.getByText(HOME_LINE, { exact: true })).toHaveCount(1);
    await expect(why.getByText(PROGRAMMER_LINE, { exact: true })).toHaveCount(0);
    await expectPinkText(why.getByText(HOME_LINE, { exact: true }), false, "the home line of Why");
    // WHY-SOURCES: only the home value stays. A channel with no fixture also has it, with no name and no masters.
    await expectSources(page, clock, dimmer.channel, [HOME_ALONE]);
    await pressChannel(page, `${rig.free.universe}/${rig.free.address}`);
    await expect(why.getByText(HOME_LINE, { exact: true })).toHaveCount(1);
    await expectSources(page, clock, undefined, [HOME_ALONE]);
    await expectMasters(page, [], uvByte);
    await pressChannel(page, uvChannel);

    // Press Move, the button of Cue stack 2, and the free cell on column 3, row 2 (A 23): the button goes there, and column 2, row 1 is free.
    const move = execute.getByRole("button", { name: "Move", exact: true });
    await useLayout(page, "Show");
    await toggle(move, true);
    await second.click();
    await expect(second).toHaveAttribute("aria-pressed", "false");
    await cellOf(3, 2).click();
    await expect(move).toHaveAttribute("aria-pressed", "false");
    await expect(cellOf(3, 2).getByRole("button", { name: /^Cue stack 2\b/ })).toHaveCount(1);
    await expect(cellOf(2, 1).getByRole("button")).toHaveCount(0);
    await expectOutput(ENGINE, debug, REST, universes);

    // Press "Cue stack options", then the button of Cue stack 1, and set its priority level to High (A 27, M16). Press "Cue stack options" again to close the options.
    // The cue stack does not start: the output is at rest.
    const optionsButton = execute.getByRole("button", { name: "Cue stack options", exact: true });
    await useLayout(page, "Show");
    await toggle(optionsButton, true);
    await first.click();
    const options = page.getByLabel("Options of Cue stack 1", { exact: true });
    await expect(options).toHaveCount(1);
    await priorityLevel(options, "High");
    await toggle(optionsButton, false);
    await expect(options).toHaveCount(0);
    await expect(first).toHaveAttribute("aria-pressed", "false");
    await expectOutput(ENGINE, debug, REST, universes);

    // Start the High cue stack, Cue stack 1: 128 at 1/27. The Why view names Cue stack 1.
    await useLayout(page, "Show");
    const highOn = await starting(clock, () => toggle(first, true));
    await expectOutput(ENGINE, debug, UV_HALF, universes);
    await expectWhy(why, { Channel: uvChannel, Fixture: dimmer.name, Playback: "Button in column 1, row 1", "Cue stack": "Cue stack 1", Cue: "Cue 1" });

    // Start the Normal cue stack, Cue stack 2, after it. Its intensity is higher and it started last, but the High cue stack has control of the UV wash (M15):
    // 128 at 1/27. The Why view still names Cue stack 1.
    await useLayout(page, "Show");
    const normalOn = await starting(clock, () => toggle(second, true));
    await expectOutput(ENGINE, debug, HIGH_OVER_NORMAL, universes);
    await expectWhy(why, { Channel: uvChannel, Fixture: dimmer.name, Playback: "Button in column 1, row 1", "Cue stack": "Cue stack 1", Cue: "Cue 1" });
    await expectSources(page, clock, dimmer.channel, [stackLine(1, REASON.priority.wins, highOn), stackLine(2, REASON.priority.loses, normalOn), HOME_BELOW]);

    // Press the cell 1/14, the dimmer of the Wash of the Mover: the Why view shows that channel (A 28). Only the Normal cue stack sets the Mover, so it names
    // Cue stack 2 on its new cell, column 3, row 2. The press does not change the output.
    const washDimmer = await channelOf(washChannel);
    await expect(washDimmer).toHaveAttribute("data-fixture", head.name);
    await washDimmer.click();
    await expect(washDimmer).toHaveAttribute("aria-selected", "true");
    await expectWhy(why, { Channel: washChannel, Fixture: head.name, Playback: "Button in column 3, row 2", "Cue stack": "Cue stack 2", Cue: "Cue 1" });
    await expectOutput(ENGINE, debug, HIGH_OVER_NORMAL, universes);

    // Record the Strobe at Red 50%: Cue stack 3. Column 2, row 1 is free, so its button goes there (A 22). It runs: 128 at 1/81.
    await recordCue(page, ENGINE, debug, [bare.name], "Red", 50, STROBE_HALF, universes);
    const third = buttonOf("Cue stack 3");
    await useLayout(page, "Show");
    await expect(cellOf(2, 1).getByRole("button", { name: /^Cue stack 3\b/ })).toHaveCount(1);
    await expect(third).toHaveAttribute("aria-pressed", "true");
    await expectOutput(ENGINE, debug, STROBE_HALF, universes);

    // Record the Strobe at Red 100%: Cue stack 4, on the next free cell, column 3, row 1. Cue stack 3 still runs, so two cue stacks set 1/81.
    // Cue stack 4 is the latest, so it has control of the colour (Q24, M17): 255 at 1/81.
    const fourthOn = await starting(clock, () => recordCue(page, ENGINE, debug, [bare.name], "Red", 100, STROBE_FULL, universes));
    const fourth = buttonOf("Cue stack 4");
    await useLayout(page, "Show");
    await expect(cellOf(3, 1).getByRole("button", { name: /^Cue stack 4\b/ })).toHaveCount(1);
    await expect(fourth).toHaveAttribute("aria-pressed", "true");
    await expect(third).toHaveAttribute("aria-pressed", "true");
    await expectOutput(ENGINE, debug, STROBE_FULL, universes);

    // Press the cell 1/81, the red channel of the Strobe: the Why view names Cue stack 4 on column 3, row 1.
    const strobeRed = await channelOf(redChannel);
    await useLayout(page, "Patch");
    await expect(strobeRed).toHaveAttribute("data-fixture", bare.name);
    await strobeRed.click();
    await expect(strobeRed).toHaveAttribute("aria-selected", "true");
    await expectWhy(why, { Channel: redChannel, Fixture: bare.name, Playback: "Button in column 3, row 1", "Cue stack": "Cue stack 4", Cue: "Cue 1" });
    await expectOutput(ENGINE, debug, STROBE_FULL, universes);

    // Stop Cue stack 3: Cue stack 4 keeps control, 255 at 1/81. Start Cue stack 3 again: it is now the latest (M17), so it has control with the lower value,
    // 128 at 1/81. The Why view names Cue stack 3 on column 2, row 1.
    await useLayout(page, "Show");
    await toggle(third, false);
    await expectOutput(ENGINE, debug, STROBE_FULL, universes);
    await expectWhy(why, { Channel: redChannel, Fixture: bare.name, Playback: "Button in column 3, row 1", "Cue stack": "Cue stack 4", Cue: "Cue 1" });
    await useLayout(page, "Show");
    const thirdOn = await starting(clock, () => toggle(third, true));
    await expectOutput(ENGINE, debug, STROBE_HALF, universes);
    await expectWhy(why, { Channel: redChannel, Fixture: bare.name, Playback: "Button in column 2, row 1", "Cue stack": "Cue stack 3", Cue: "Cue 1" });
    await expectSources(page, clock, "Red", [stackLine(3, REASON.latest.wins, thirdOn), stackLine(4, REASON.latest.loses, fourthOn), HOME_BELOW]);

    // WHY-PALETTE: select the Strobe in the programmer and set Red 100% and Green 60%: 255 at 1/81 and 153 at 1/82.
    const programmer = programmerOf(page);
    const fixtures = programmer.getByRole("group", { name: "Fixtures", exact: true });
    const strobe = fixtures.getByRole("button", { name: bare.name, exact: true });
    await useLayout(page, "Programmer");
    await toggle(strobe, true);
    const heldOn = await starting(clock, () => faderTo(programmer, "Red", 100));
    await faderTo(programmer, "Green", 60);
    await expectOutput(ENGINE, debug, STROBE_ORANGE, universes);

    // PROGRAMMER-PINK: the programmer holds the colour of the Strobe. Red, Green and Blue have a pink thumb together, and the Intensity fader has none: the programmer holds no intensity of the Strobe.
    // The Why view of 1/81 gives the programmer line, in pink, and it names no cue stack.
    await useLayout(page, "Programmer");
    await expectHeldFaders(page, { Intensity: false, Red: true, Green: true, Blue: true }, "while the programmer holds the colour of the Strobe");
    await useLayout(page, "Patch");
    await expect(why.getByText(PROGRAMMER_LINE, { exact: true })).toHaveCount(1);
    await expect(why.getByLabel("Cue stack", { exact: true })).toHaveCount(0);
    await expectPinkText(why.getByText(PROGRAMMER_LINE, { exact: true }), true, "the programmer line of Why");
    // WHY-SOURCES: the programmer is first, and the 2 cue stacks stay below it. 12 s later each has 12 s more.
    const heldRed = (started: Started) => [programmerLine(started), stackLine(3, REASON.programmer.loses, thirdOn), stackLine(4, REASON.programmer.loses, fourthOn), HOME_BELOW];
    await expectSources(page, clock, "Red", heldRed(heldOn));
    await clock.advance(LATER);
    await expectSources(page, clock, "Red", heldRed(heldOn));

    // Type the name Orange and press "Store colour palette" (A 24). Press the palette button Orange: the programmer refers to the palette. The output does not change.
    await showAttribute(page, "Palettes");
    await programmer.getByLabel("Palette name", { exact: true }).fill("Orange");
    await programmer.getByRole("button", { name: "Store colour palette", exact: true }).click();
    await expect(programmer.getByRole("alert")).toHaveCount(0);
    const orange = programmer.getByRole("group", { name: "Colour palettes", exact: true }).getByRole("button", { name: "Orange", exact: true });
    await expect(orange).toHaveCount(1);
    await orange.click();
    await expect(programmer.getByRole("alert")).toHaveCount(0);
    await expectOutput(ENGINE, debug, STROBE_ORANGE, universes);
    // WHY-SOURCES: the palette is a new value on a channel that the programmer holds: its time goes on.
    await expectSources(page, clock, "Red", heldRed(heldOn));

    // PROGRAMMER-PINK: Release in the bar takes the pink away. The output is the same as before the programmer held the colour, 128 at 1/81. The thumbs are not pink,
    // and the Why view names Cue stack 3 again, with no programmer line. The palette Orange then gives the Strobe its colour again, as before.
    await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
    await expectOutput(ENGINE, debug, STROBE_HALF, universes);
    await expectWhy(why, { Channel: redChannel, Fixture: bare.name, Playback: "Button in column 2, row 1", "Cue stack": "Cue stack 3", Cue: "Cue 1" });
    await expect(why.getByText(PROGRAMMER_LINE, { exact: true })).toHaveCount(0);
    await expectSources(page, clock, "Red", [stackLine(3, REASON.latest.wins, thirdOn), stackLine(4, REASON.latest.loses, fourthOn), HOME_BELOW]);
    await useLayout(page, "Programmer");
    await expectHeldFaders(page, { Intensity: false, Red: false, Green: false, Blue: false }, "after Release of the colour of the Strobe");
    const heldAgain = await starting(clock, () => orange.click());
    await expect(programmer.getByRole("alert")).toHaveCount(0);
    await expectOutput(ENGINE, debug, STROBE_ORANGE, universes);
    // WHY-SOURCES: after Release the time of the programmer starts again.
    await expectSources(page, clock, "Red", heldRed(heldAgain));

    // Press Record: Cue stack 5, with its button on the next free cell, column 4, row 1. Its cue refers to the palette Orange (Q21). It is the latest, so it has control
    // of the colour of the Strobe (M17): 255 at 1/81 and 153 at 1/82. The Why view of 1/81 names Cue stack 5 and the palette Orange.
    await useLayout(page, "Programmer");
    const fifthOn = await starting(clock, async () => {
      await programmer.getByRole("button", { name: "Record", exact: true }).click();
      await expect(strobe).toHaveAttribute("aria-pressed", "false");
    });
    const fifth = buttonOf("Cue stack 5");
    await useLayout(page, "Show");
    await expect(cellOf(4, 1).getByRole("button", { name: /^Cue stack 5\b/ })).toHaveCount(1);
    await expect(fifth).toHaveAttribute("aria-pressed", "true");
    await expectOutput(ENGINE, debug, STROBE_ORANGE, universes);
    await expectWhy(why, { Channel: redChannel, Fixture: bare.name, Playback: "Button in column 4, row 1", "Cue stack": "Cue stack 5", Cue: "Cue 1", Palette: "Orange" });

    // Press the cell 1/82, the green channel of the Strobe: the palette Orange also gives it its value.
    const strobeGreen = await channelOf(greenChannel);
    await expect(strobeGreen).toHaveAttribute("data-fixture", bare.name);
    await strobeGreen.click();
    await expect(strobeGreen).toHaveAttribute("aria-selected", "true");
    await expectWhy(why, { Channel: greenChannel, Fixture: bare.name, Playback: "Button in column 4, row 1", "Cue stack": "Cue stack 5", Cue: "Cue 1", Palette: "Orange" });
    await expectOutput(ENGINE, debug, STROBE_ORANGE, universes);

    // Press the cell 1/81 again, then stop Cue stack 5: Cue stack 3 gets control of the Strobe again, 128 at 1/81. Its cue holds its own value, so the Why view has no palette.
    await useLayout(page, "Patch");
    await strobeRed.click();
    await expect(strobeRed).toHaveAttribute("aria-selected", "true");
    await expectWhy(why, { Channel: redChannel, Fixture: bare.name, Playback: "Button in column 4, row 1", "Cue stack": "Cue stack 5", Cue: "Cue 1", Palette: "Orange" });
    // WHY-SOURCES: the line of a cue stack names its palette, also while the programmer has control.
    const withOrange = (reason: string): Source => ({ ...stackLine(5, reason, fifthOn), source: "Cue stack 5, Cue 1, Palette Orange" });
    await expectSources(page, clock, "Red", [withOrange(REASON.latest.wins), stackLine(3, REASON.latest.loses, thirdOn), stackLine(4, REASON.latest.loses, fourthOn), HOME_BELOW]);
    await useLayout(page, "Programmer");
    await toggle(strobe, true);
    const overOrange = await starting(clock, () => faderTo(programmer, "Red", 100));
    await expectSources(page, clock, "Red", [programmerLine(overOrange), withOrange(REASON.programmer.loses), ...heldRed(overOrange).slice(1)]);
    await (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
    await expectOutput(ENGINE, debug, STROBE_ORANGE, universes);
    await useLayout(page, "Show");
    await toggle(fifth, false);
    await expectOutput(ENGINE, debug, STROBE_HALF, universes);
    await expectWhy(why, { Channel: redChannel, Fixture: bare.name, Playback: "Button in column 2, row 1", "Cue stack": "Cue stack 3", Cue: "Cue 1" });

    // Select the Mover in the programmer and set it to 500° pan and 150° tilt. Type the name Drums and press "Store position palette" (A 26).
    // Press the palette button Drums: the programmer refers to the palette. The output does not change.
    const mover = fixtures.getByRole("button", { name: head.name, exact: true });
    await useLayout(page, "Programmer");
    await toggle(mover, true);
    await showFader(programmer.page(), "Pan");
    await degreesTo(programmer.getByRole("slider", { name: "Pan", exact: true }), 500);
    await degreesTo(programmer.getByRole("slider", { name: "Tilt", exact: true }), 150);
    await expectOutput(ENGINE, debug, MOVER_DRUMS, universes);
    await showAttribute(page, "Palettes");
    await programmer.getByLabel("Palette name", { exact: true }).fill("Drums");
    await programmer.getByRole("button", { name: "Store position palette", exact: true }).click();
    await expect(programmer.getByRole("alert")).toHaveCount(0);
    const drums = programmer.getByRole("group", { name: "Position palettes", exact: true }).getByRole("button", { name: "Drums", exact: true });
    await expect(drums).toHaveCount(1);
    await drums.click();
    await expect(programmer.getByRole("alert")).toHaveCount(0);
    await expectOutput(ENGINE, debug, MOVER_DRUMS, universes);

    // Press Record: Cue stack 6, with its button on the next free cell, column 5, row 1. Its cue refers to the palette Drums (Q21). The output does not change.
    await useLayout(page, "Programmer");
    const sixthOn = await starting(clock, async () => {
      await programmer.getByRole("button", { name: "Record", exact: true }).click();
      await expect(mover).toHaveAttribute("aria-pressed", "false");
    });
    const sixth = buttonOf("Cue stack 6");
    await useLayout(page, "Show");
    await expect(cellOf(5, 1).getByRole("button", { name: /^Cue stack 6\b/ })).toHaveCount(1);
    await expect(sixth).toHaveAttribute("aria-pressed", "true");
    await expectOutput(ENGINE, debug, MOVER_DRUMS, universes);

    // Press the cell 1/1, the pan of the Mover, then the cell 1/3, its tilt: the Why view names Cue stack 6 and the palette Drums.
    await useLayout(page, "Patch");
    for (const { coarse: channel, name } of [head.pan, head.tilt]) {
      const cell = await channelOf(channel);
      await expect(cell).toHaveAttribute("data-fixture", head.name);
      await cell.click();
      await expect(cell).toHaveAttribute("aria-selected", "true");
      await expectWhy(why, { Channel: channel, Fixture: head.name, Playback: "Button in column 5, row 1", "Cue stack": "Cue stack 6", Cue: "Cue 1", Palette: "Drums" });
      // WHY-SOURCES: pan and tilt follow no master.
      await expectSources(page, clock, name, [{ ...stackLine(6, REASON.only.wins, sixthOn), source: "Cue stack 6, Cue 1, Palette Drums" }, HOME_BELOW]);
      await expectMasters(page, [], uvByte);
    }
    await expectOutput(ENGINE, debug, MOVER_DRUMS, universes);

    // Press the cell 1/14, the dimmer of the Wash of the Mover: Cue stack 2 gives it its own value, so the Why view has no palette.
    await (await channelOf(washChannel)).click();
    await expect(washDimmer).toHaveAttribute("aria-selected", "true");
    await expectWhy(why, { Channel: washChannel, Fixture: head.name, Playback: "Button in column 3, row 2", "Cue stack": "Cue stack 2", Cue: "Cue 1" });

    // The Why view stays at the right of the Patch: the Patch has no button Why that closes it. The output does not change.
    await expect(whyButton, "the Patch has no button Why to close the view").toHaveCount(0);
    await expect(why).toHaveCount(1);
    await expect(patch.getByRole("region", { name: "Why", exact: true }), "Why is not inside the Patch").toHaveCount(0);
    await expectOutput(ENGINE, debug, MOVER_DRUMS, universes);

    // PALETTE-USED-BY: press "Used by" in the programmer, then the palette button Orange: the Used by list of Orange shows Cue 1 of Cue stack 5 (A 30).
    // Cue stack 5 is stopped, but its cue still refers to Orange. The press does not apply the palette, so the output does not change.
    const usedByButton = programmer.getByRole("button", { name: "Used by", exact: true });
    await useLayout(page, "Programmer");
    await toggle(usedByButton, true);
    // TOOL-EDGE (A 108): Used by of the programmer is a switch in its view and not a tool of the desk, so the edge of the desk has no colour.
    await expectDeskEdge(page, "none", "while Used by of the programmer is on");
    await orange.click();
    await expectUsedBy(page, "Orange", ["Cue stack 5, Cue 1"]);
    await expectOutput(ENGINE, debug, MOVER_DRUMS, universes);

    // Press the palette button Drums: the list of Drums replaces the list of Orange. It shows Cue 1 of Cue stack 6.
    await useLayout(page, "Programmer");
    await drums.click();
    await expectUsedBy(page, "Drums", ["Cue stack 6, Cue 1"]);
    await expect(page.getByRole("region", { name: "Used by Orange", exact: true })).toHaveCount(0);
    await expectOutput(ENGINE, debug, MOVER_DRUMS, universes);

    // Press "Used by" again: the list closes. Select the Strobe and press Orange: the programmer gives the Strobe the colour of Orange, 255 at 1/81 and 153 at 1/82.
    await useLayout(page, "Programmer");
    await toggle(usedByButton, false);
    await expect(page.getByRole("region", { name: /^Used by / })).toHaveCount(0);
    await toggle(strobe, true);
    await orange.click();
    await expect(programmer.getByRole("alert")).toHaveCount(0);
    await expectOutput(ENGINE, debug, DRUMS_ORANGE, universes);

    // Open the list of Orange again. The programmer refers to Orange, but it is not a cue, so the list still shows only Cue stack 5.
    await useLayout(page, "Programmer");
    await toggle(usedByButton, true);
    await orange.click();
    await expectUsedBy(page, "Orange", ["Cue stack 5, Cue 1"]);
    await expectOutput(ENGINE, debug, DRUMS_ORANGE, universes);

    // Press Record: Cue stack 7, with its button on the next free cell, column 6, row 1. Its cue refers to Orange (Q21). It is the latest, so the output does not change.
    // The open list follows the show at once: it shows Cue stack 5 and Cue stack 7.
    await useLayout(page, "Programmer");
    await programmer.getByRole("button", { name: "Record", exact: true }).click();
    await expect(strobe).toHaveAttribute("aria-pressed", "false");
    const seventh = buttonOf("Cue stack 7");
    await useLayout(page, "Show");
    await expect(cellOf(6, 1).getByRole("button", { name: /^Cue stack 7\b/ })).toHaveCount(1);
    await expect(seventh).toHaveAttribute("aria-pressed", "true");
    await expectUsedBy(page, "Orange", ["Cue stack 5, Cue 1", "Cue stack 7, Cue 1"]);
    await expectOutput(ENGINE, debug, DRUMS_ORANGE, universes);

    // The list of Drums does not change: it shows only Cue stack 6.
    await useLayout(page, "Programmer");
    await drums.click();
    await expectUsedBy(page, "Drums", ["Cue stack 6, Cue 1"]);
    await orange.click();
    await expectUsedBy(page, "Orange", ["Cue stack 5, Cue 1", "Cue stack 7, Cue 1"]);

    // Press Remove in Execute, then the button of Cue stack 5 (A 31): the desk removes the stopped cue stack and its cue. Column 4, row 1 is free, and Remove is not pressed.
    // The list of Orange shows only Cue stack 7. Cue stack 5 did not run, so the output does not change.
    // TOOL-EDGE (A 108): Remove is a red button, and the edge of the desk is red while it is on, also while Used by of the programmer is on. When Remove ends, the edge has no colour.
    const remove = execute.getByRole("button", { name: "Remove", exact: true });
    await useLayout(page, "Show");
    await expectRedButton(remove, "Remove while it is off");
    await toggle(remove, true);
    await expectRedButton(remove, "Remove while it is on");
    await expectDeskEdge(page, "red", "while Remove is on");
    await fifth.click();
    await expect(remove).toHaveAttribute("aria-pressed", "false");
    await expectDeskEdge(page, "none", "after Remove removes a cue stack");
    await expect(buttonOf("Cue stack 5")).toHaveCount(0);
    await expect(cellOf(4, 1).getByRole("button")).toHaveCount(0);
    await expectUsedBy(page, "Orange", ["Cue stack 7, Cue 1"]);
    await expectOutput(ENGINE, debug, DRUMS_ORANGE, universes);

    // Press Remove, then the button of Cue stack 6, which runs: the desk removes it, and the pan and the tilt of the Mover go to the value below, 0.
    // Cue stack 7 keeps the Strobe at Orange: 255 at 1/81 and 153 at 1/82. The list of Drums is empty.
    await useLayout(page, "Show");
    await toggle(remove, true);
    await sixth.click();
    await expect(remove).toHaveAttribute("aria-pressed", "false");
    await expect(buttonOf("Cue stack 6")).toHaveCount(0);
    await expect(cellOf(5, 1).getByRole("button")).toHaveCount(0);
    await expectOutput(ENGINE, debug, STROBE_ORANGE, universes);
    await useLayout(page, "Programmer");
    await drums.click();
    await expectUsedBy(page, "Drums", []);
    await expectOutput(ENGINE, debug, STROBE_ORANGE, universes);

    // The other cue stacks do not change: Cue stack 7 is on column 6, row 1, and the list of Orange still shows it. Press "Used by" again: the list closes.
    await useLayout(page, "Show");
    await expect(cellOf(6, 1).getByRole("button", { name: /^Cue stack 7\b/ })).toHaveCount(1);
    await useLayout(page, "Programmer");
    await orange.click();
    await expectUsedBy(page, "Orange", ["Cue stack 7, Cue 1"]);
    await toggle(usedByButton, false);
    await expect(page.getByRole("region", { name: /^Used by / })).toHaveCount(0);
    await expectOutput(ENGINE, debug, STROBE_ORANGE, universes);
  } finally {
    udp.close();
  }
});

/** The Strobe at Orange only: Red 100% and Green 60%, 255 at 1/81 and 153 at 1/82. */
const ORANGE_ONLY: Lit = { ...REST, "1/81": 255, "1/82": 153 };
/** The Strobe at Lime only: Green 100%, 255 at 1/82. */
const LIME_ONLY: Lit = { ...REST, "1/82": 255 };
/** The Strobe at Lime and the Mover at Drums: 255 at 1/82, and the pan and the tilt of Drums at 1/1 to 1/4. */
const LIME_DRUMS: Lit = { ...LIME_ONLY, "1/1": 237, "1/2": 9, "1/3": 202, "1/4": 26 };
/** The Strobe at its own Red 50%: 128 at 1/81. */
const RED_HALF: Lit = { ...REST, "1/81": 128 };
/** The Strobe at the own Red 20% of Cue 1 of Cue stack 2: 51 at 1/81. */
const RED_LOW: Lit = { ...REST, "1/81": 51 };

/** The Fade out of Cue stack 1 with Chase timing: the text in the field "Fade out", and the time in milliseconds. */
const FADE_OUT = "2";
const FADE_OUT_MS = 2000;
/**
 * Each cue of Cue stack 1 with Chase timing (A 50): its output, the palette that it refers to for the red channel of the Strobe, the red and the green of the Strobe,
 * and its Fade in and its Hold together, in milliseconds. Cue 1 and Cue 3 keep the Fade in 0 s of a new cue (A 39), and Cue 1 and Cue 2 keep the Hold 1 s (A 49).
 * The operator types the Fade in 0.4 s for Cue 2 and the Hold 1.5 s for Cue 3, so each cue has a different time. Cue 2 gives the red channel the value 0 of Lime.
 */
const CHASE = [
  { lit: ORANGE_ONLY, palette: "Orange", strobe: { Red: 255, Green: 153 }, ms: 1000 },
  { lit: LIME_DRUMS, palette: "Lime", strobe: { Red: 0, Green: 255 }, ms: 400 + 1000 },
  { lit: RED_HALF, palette: undefined, strobe: { Red: 128, Green: 0 }, ms: 1500 },
];
type ChaseCue = (typeof CHASE)[number];
/** The time from the start of a cue to the read of the test: in the Hold of each cue, after the Fade in of Cue 2 and before the end of the Hold of Cue 1. */
const READ_MS = 700;
/** In the order Random the test finds the cue of a step at the output. */
const AT_OUTPUT = 0;
/**
 * The orders of Chase timing (A 52), each with the cue of each step that the test reads, from Cue 1 (A 50). The operator presses Stop in Running in the last step
 * of Loop, Ping-pong and Random. One time stops by itself after the Hold of Cue 3. With the Time unit Beats, the numbers of the Fade in and the Hold are beats (CHASE-BEATS).
 */
const ORDERS = [
  { order: "Loop", unit: "Beats", cues: [1, 2, 3, 1, 2] },
  { order: "Loop", unit: "Seconds", cues: [1, 2, 3, 1, 2] },
  { order: "Ping-pong", unit: "Seconds", cues: [1, 2, 3, 2, 1] },
  { order: "Random", unit: "Seconds", cues: [1, AT_OUTPUT, AT_OUTPUT, AT_OUTPUT, AT_OUTPUT, AT_OUTPUT] },
  { order: "One time", unit: "Seconds", cues: [1, 2, 3] },
] as const;
/** The tempo of a new desk in beats a minute, which the test does not change. */
const TEMPO = 124;

/** The number of the cue of Cue stack 1 with Chase timing that has the values `lit` at the output. */
function cueAt(lit: Lit): number {
  const at = CHASE.findIndex((cue) => isDeepStrictEqual(cue.lit, lit));
  expect(at, `the output ${JSON.stringify(lit)} has the values of a cue of Cue stack 1`).toBeGreaterThanOrEqual(0);
  return at + 1;
}

/** Types `text` in the time field `field` and presses Enter. The field keeps the time. */
async function typeTime(field: Locator, text: string) {
  await field.fill(text);
  await field.press("Enter");
  await expect(field).toHaveValue(text);
}

/** The time of the first frame of `device` after the time `after` that is not the same as the frame at `after`. */
function changeOf(frames: Frame[], device: string, after: number): number {
  const own = frames.filter((frame) => frame.device === device);
  const last = own.filter((frame) => timeOf(frame) <= after).at(-1);
  const changed = own.find((frame) => timeOf(frame) > after && !isDeepStrictEqual(frame.channels, last?.channels));
  if (!changed) throw new Error(`The output did not change after ${after} ms.`);
  return timeOf(changed);
}

/**
 * The checks of each frame of the Fade out of `cue` (A 40) after the time `before` in the Hold of the cue: from the first frame that changes, the red and the green
 * of the Strobe go in a straight line from the values of the cue to 0 in the Fade out, and then stay at 0. The Fade out starts at the frame of the stop, 1 frame before that change.
 */
function fadeOutChecks(recording: Recording, device: string, before: number, cue: ChaseCue): Checked[] {
  const start = changeOf(recording.frames, device, before);
  return Object.entries(cue.strobe).map(([channel, value]) =>
    expectFade(recording, { fixture: "Strobe", channel, from: start, to: start + FADE_OUT_MS, start: value, end: 0, tolerance: { frames: 1, value: 1 } }),
  );
}

/**
 * A slow connection between the desk and the engine: after `hold`, it holds the next answer to Why, and each answer after it, until `release`.
 * The pictures still come through. The desk matches each answer to its request in order, so the answers after the held answer wait with it.
 */
async function slowConnection(page: Page, engine: string) {
  let armed = false;
  let held: (() => void)[] | undefined;
  const events = new EventEmitter();
  await page.routeWebSocket(`ws://${engine}/api`, (desk) => {
    const server = desk.connectToServer();
    server.onMessage((message) => {
      const reply: unknown = JSON.parse(String(message));
      const object = typeof reply === "object" && reply !== null;
      const forward = () => desk.send(message);
      if (held && !(object && ("Picture" in reply || "Changed" in reply || "Health" in reply))) held.push(forward);
      else if (armed && object && "Why" in reply) {
        [armed, held] = [false, [forward]];
        events.emit("held");
      }
      else forward();
    });
  });
  return {
    hold: () => {
      armed = true;
    },
    holding: () => held !== undefined,
    /** The event `held`: the connection holds back an answer. */
    events,
    release: () => {
      const answers = held ?? [];
      held = undefined;
      for (const answer of answers) answer();
    },
  };
}

/** Presses the cell `channel` of `fixture` on the universe grid of the Patch: the Why view then shows that channel (A 28). */
async function selectChannel(page: Page, channel: string, fixture: string) {
  await useLayout(page, "Patch");
  const cell = page.getByRole("region", { name: "Patch" }).getByRole("grid", { name: "Universe 1", exact: true }).getByRole("gridcell", { name: channel, exact: true });
  await expect(cell).toHaveAttribute("data-fixture", fixture);
  await cell.click();
  await expect(cell).toHaveAttribute("aria-selected", "true");
}

/** Types `name` in the field "Palette name" of the programmer and presses the button that stores it as a `kind` palette. It gives the palette button `name`. */
async function storePalette(programmer: Locator, kind: "colour" | "position", name: string) {
  await showAttribute(programmer.page(), "Palettes");
  await programmer.getByLabel("Palette name", { exact: true }).fill(name);
  await programmer.getByRole("button", { name: `Store ${kind} palette`, exact: true }).click();
  await expect(programmer.getByRole("alert")).toHaveCount(0);
  const button = programmer.getByRole("group", { name: kind === "colour" ? "Colour palettes" : "Position palettes", exact: true }).getByRole("button", { name, exact: true });
  await expect(button).toHaveCount(1);
  return button;
}

/** Presses "Cue stack options", then the button of Cue stack `n`, runs `use` on its options, and presses "Cue stack options" again. The cue stack does not start or stop. */
async function inOptionsOfStack(page: Page, use: (options: Locator) => Promise<void>, n = 1) {
  const execute = page.getByRole("region", { name: "Execute", exact: true });
  const optionsButton = execute.getByRole("button", { name: "Cue stack options", exact: true });
  await useLayout(page, "Show");
  await toggle(optionsButton, true);
  await execute.getByRole("grid").getByRole("button", { name: new RegExp(`^Cue stack ${n}\\b`) }).click();
  const options = page.getByLabel(`Options of Cue stack ${n}`, { exact: true });
  await expect(options).toHaveCount(1);
  await use(options);
  await useLayout(page, "Show");
  await toggle(optionsButton, false);
  await expect(options).toHaveCount(0);
}

/** In the options of Cue stack 1, presses Record: Cue stack 1 gets Cue `n` after its last cue (A 49), and the output is at rest. */
async function recordCueInto(page: Page, engine: string, debug: Locator, n: number) {
  await inOptionsOfStack(page, async (options) => {
    await expect(options.getByRole("group", { name: `Cue ${n}`, exact: true })).toHaveCount(0);
    await options.getByRole("button", { name: `Record Cue ${n}`, exact: true }).click();
    await expect(options.getByRole("group", { name: `Cue ${n}`, exact: true })).toHaveCount(1);
  });
  await expectOutput(engine, debug, REST);
}

// WHY-CUE-GO (FR10.2, DP10.2): with Cue timing, the Why view names the active cue and its palette after each press on Go and Back, and not Cue 1.
// The operator records Cue stack 1 with three cues: Cue 1 refers to the colour palette Orange on the Strobe, Cue 2 refers to the colour palette Lime on the Strobe and
// the position palette Drums on the Mover, and Cue 3 holds its own Red 50% on the Strobe and no palette. Each cue has the Fade in 0 s (A 39), so each press shows at once at the output.
// The operator sets the Timing of Cue stack 1 to Cue timing and starts it. The test reads each press at the output in the debug mode, and then the Why view of a channel:
// - Cue 1: Cue 1 and the palette Orange. - Go: Cue 2 with Lime on the green channel and Drums on the pan and the tilt. - Go: Cue 3 with no line "Palette" on the red channel.
// - Back: Cue 2 with Lime again. - Back: Cue 1 with Orange again, also with no new press on the channel. The playback and the cue stack stay the same.
// WHY-CHASE-CUE (FR10.2, DP10.2): with Chase timing, the Why view names the cue at the output and its palette while the cue stack plays, and while it fades out after Stop.
// It follows the output live with no new press. The operator stops Cue stack 1, sets Chase timing, types the Fade in 0.4 s for Cue 2, the Hold 1.5 s for Cue 3 and the Fade out 2 s.
// The red channel of the Strobe stays selected. For each Order the operator starts Cue stack 1, and the test reads the output and the Why view in the Hold of each cue:
// - Loop: Cue 1, Cue 2, Cue 3, Cue 1, Cue 2. - Ping-pong: Cue 1, Cue 2, Cue 3, Cue 2, Cue 1. - Random: Cue 1, then the cue at the output. - One time: Cue 1, Cue 2, Cue 3.
// Cue 1 names Orange, Cue 2 names Lime, and Cue 3 has no line "Palette". The test reads in virtual time, so each read is at a known time of the chase.
// The first run has the Time unit Beats, and the others have Seconds: in both the Why view names the cue at the output, also in the Fade out, which takes seconds (CHASE-BEATS).
// Stop in Running in the last cue: half of the Fade out later the cue stack is past the end of that cue in its chase, but the output fades from that cue, and the Why view names it.
// One time stops by itself after the Hold of Cue 3: in its Fade out the Why view names Cue 3. After each Fade out the output is at rest, and the Why view gives its home line.
// At the end of the Fade out of One time the connection is slow: the answer to Why comes after the last picture. The Why view then asks again, so it gives its home line with no new frame.
// WHY-REFER-CUE (FR10.2, DP10.2): when the active cue refers to another cue stack, the Why view names the playing button as the playback, and the inner cue stack, its cue and its palette.
// The operator sets the Order of Cue stack 1 to Loop again and records Cue stack 2 with its own Red 20% on the Strobe. In the options of Cue stack 2 the operator sets Cue timing and
// picks Cue stack 1 in the list "Refer to cue stack": Cue 2 of Cue stack 2 refers to Cue stack 1. The operator starts Cue stack 2: Why names Cue stack 2 and Cue 1. After Go, the button of
// Cue stack 1 stays off, and Cue stack 1 plays from cue to cue on time (A 60). In the Hold of each cue Why names the button of Cue stack 2 in column 2, row 1, Cue stack 1, its cue and its palette:
// Cue 1 with Orange, Cue 2 with Lime, Cue 3 with no palette, and Cue 1 with Orange again.
// WHY-SOURCES: the line of Cue stack 1 then says "By Cue stack 2, Cue 2", with the time since Cue stack 2 started. After that, one state after the other:
// - With the other end Stay, Stop keeps Cue stack 1 in its Cue 2. Below Cue stack 2 on the level High it keeps its line and its cue, also when its chase would be in another cue. With Reveal its line goes.
// - Cue stack 3 in its Fade out has a line for the dimmer of the Mover, which fades, and no line for its gobo, which went to its home value at once.
// - A value in Channels: the masters start from this value. In the Fade of its Release the programmer keeps its line and its time, and the Grand Master shows its level with no values.
// - A value on a channel with no fixture: it follows Blackout and not the Grand Master.
test("record Cue stack 1 with three cues, Cue 1 at the colour palette Orange, Cue 2 at the colour palette Lime and the position palette Drums, Cue 3 at its own Red 50%, and set Cue timing: the Why view names the active cue and its palette at the start and after each press on Go and Back, and the cue with its own value shows no palette; set Chase timing: in the orders Loop, Ping-pong, Random and One time the Why view of the selected channel follows the cue at the output and its palette with no new press, with the Time unit Beats and Seconds, also in the Fade out after Stop and after the last cue of One time, and also when an answer to the Why view comes late; record Cue stack 2 with its own Cue 1 and Cue timing, and its Cue 2 refers to Cue stack 1: after Go the Why view names the button of Cue stack 2 as the playback, and Cue stack 1, the cue of Cue stack 1 at the output and its palette, with no new press", { tag: ["@WHY-CUE-GO", "@WHY-CHASE-CUE", "@WHY-REFER-CUE", "@TEMPO-LIVE", "@CHASE-BEATS", "@WHY-SOURCES"] }, async ({ page, engine: ENGINE, network, clock, recording, check }) => {
  test.slow();
  // The output of OUT-DDP to a fake DDP device, in debug mode. The output is at rest. The mark keeps the patch and the output for the checks of the frames.
  // The connection of the desk goes through a slow connection that holds no answer until the test asks for it.
  const device = await network.plug("Strip");
  const slow = await slowConnection(page, ENGINE);
  await page.goto(`/?engine=ws://${ENGINE}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: "60" } })).toBe("Accepted");
  const debug = await debugOf(page, device.address);
  await expectOutput(ENGINE, debug, REST);
  await clock.advance(await framePeriod(ENGINE));
  await recording.mark();

  const programmer = programmerOf(page);
  const fixtures = programmer.getByRole("group", { name: "Fixtures", exact: true });
  const strobe = fixtures.getByRole("button", { name: "Strobe", exact: true });
  const mover = fixtures.getByRole("button", { name: "Mover", exact: true });
  const execute = page.getByRole("region", { name: "Execute", exact: true });
  const first = execute.getByRole("grid").getByRole("button", { name: /^Cue stack 1\b/ });
  const cellOne = execute.getByRole("grid").getByRole("gridcell", { name: "Column 1, row 1", exact: true });
  const why = page.getByRole("region", { name: "Why", exact: true });
  const release = async () => (await barControls(page)).getByRole("button", { name: "Release", exact: true }).click();
  /**
   * The lines of Why for a channel of Cue stack `stack` that plays on the button in column `column`, row 1. The button of Cue stack 1 is in column 1, row 1, and
   * the button of Cue stack 2 is in column 2, row 1.
   */
  const lines = (channel: string, fixture: string, cue: number, palette?: string, column = 1, stack = column): Why => ({
    Channel: channel, Fixture: fixture, Playback: `Button in column ${column}, row 1`, "Cue stack": `Cue stack ${stack}`, Cue: `Cue ${cue}`, ...(palette === undefined ? {} : { Palette: palette }),
  });
  /** Presses Go or Back in the cell of Cue stack 1 in Execute. */
  const press = async (button: "Go" | "Back") => {
    await useLayout(page, "Show");
    await cellOne.getByRole("button", { name: button, exact: true }).click();
  };

  // Record Cue 1: the Strobe at Red 100% and Green 60%, stored as the colour palette Orange. Release, then press Orange: the programmer refers to the palette.
  // Record makes Cue stack 1, which runs: Orange at the output. Its button stops it, and the output is at rest.
  await useLayout(page, "Programmer");
  await toggle(strobe, true);
  await faderTo(programmer, "Red", 100);
  await faderTo(programmer, "Green", 60);
  await expectOutput(ENGINE, debug, ORANGE_ONLY);
  const orange = await storePalette(programmer, "colour", "Orange");
  await release();
  await expectOutput(ENGINE, debug, REST);
  await useLayout(page, "Programmer");
  await orange.click();
  await expect(programmer.getByRole("alert")).toHaveCount(0);
  await expectOutput(ENGINE, debug, ORANGE_ONLY);
  await useLayout(page, "Programmer");
  await programmer.getByRole("button", { name: "Record", exact: true }).click();
  await expect(strobe).toHaveAttribute("aria-pressed", "false");
  await useLayout(page, "Show");
  await expect(cellOne.getByRole("button", { name: /^Cue stack 1\b/ })).toHaveCount(1);
  await expect(first).toHaveAttribute("aria-pressed", "true");
  await expectOutput(ENGINE, debug, ORANGE_ONLY);
  await useLayout(page, "Show");
  await toggle(first, false);
  await expectOutput(ENGINE, debug, REST);

  // Record Cue 2: the Strobe at Green 100%, stored as the colour palette Lime, and the Mover at 500° pan and 150° tilt, stored as the position palette Drums.
  // The programmer refers to both palettes. Record in the options of Cue stack 1 adds Cue 2.
  await useLayout(page, "Programmer");
  await toggle(strobe, true);
  await faderTo(programmer, "Green", 100);
  await expectOutput(ENGINE, debug, LIME_ONLY);
  const lime = await storePalette(programmer, "colour", "Lime");
  await release();
  await expectOutput(ENGINE, debug, REST);
  await useLayout(page, "Programmer");
  await lime.click();
  await expect(programmer.getByRole("alert")).toHaveCount(0);
  await expectOutput(ENGINE, debug, LIME_ONLY);
  await useLayout(page, "Programmer");
  await toggle(mover, true);
  await showFader(programmer.page(), "Pan");
  await degreesTo(programmer.getByRole("slider", { name: "Pan", exact: true }), 500);
  await degreesTo(programmer.getByRole("slider", { name: "Tilt", exact: true }), 150);
  await expectOutput(ENGINE, debug, LIME_DRUMS);
  const drums = await storePalette(programmer, "position", "Drums");
  await drums.click();
  await expect(programmer.getByRole("alert")).toHaveCount(0);
  await expectOutput(ENGINE, debug, LIME_DRUMS);
  await recordCueInto(page, ENGINE, debug, 2);

  // Record Cue 3: the Strobe at its own Red 50%, 128 at 1/81. It refers to no palette.
  await useLayout(page, "Programmer");
  await toggle(strobe, true);
  await faderTo(programmer, "Red", 50);
  await expectOutput(ENGINE, debug, RED_HALF);
  await recordCueInto(page, ENGINE, debug, 3);

  // Set the Timing of Cue stack 1 to Cue timing in its options (A 54), then start it with its button: it stays on Cue 1, Orange at the output.
  await inOptionsOfStack(page, async (options) => {
    const radio = options.getByRole("radiogroup", { name: "Timing", exact: true }).getByRole("radio", { name: "Cue timing", exact: true });
    await radio.click();
    await expect(radio).toHaveAttribute("aria-checked", "true");
  });
  await expectOutput(ENGINE, debug, REST);
  await useLayout(page, "Show");
  await expect(cellOne.getByRole("button", { name: "Go", exact: true })).toHaveCount(1);
  await expect(cellOne.getByRole("button", { name: "Back", exact: true })).toHaveCount(1);
  await toggle(first, true);
  await expectOutput(ENGINE, debug, ORANGE_ONLY);

  // Cue 1: Why names Cue 1 and the palette Orange for the red channel and the green channel of the Strobe. The green channel stays selected for the next press.
  await selectChannel(page, "1/81", "Strobe");
  await expectWhy(why, lines("1/81", "Strobe", 1, "Orange"));
  await selectChannel(page, "1/82", "Strobe");
  await expectWhy(why, lines("1/82", "Strobe", 1, "Orange"));

  // Go: Cue 2 at the output, Lime and Drums. The Why view of the green channel follows with no new press on the channel: Cue 2 and Lime, and no more Orange.
  // The pan and the tilt of the Mover name Cue 2 and the palette Drums.
  await press("Go");
  await expectOutput(ENGINE, debug, LIME_DRUMS);
  await expectWhy(why, lines("1/82", "Strobe", 2, "Lime"));
  for (const channel of ["1/1", "1/3"]) {
    await selectChannel(page, channel, "Mover");
    await expectWhy(why, lines(channel, "Mover", 2, "Drums"));
  }
  await expectOutput(ENGINE, debug, LIME_DRUMS);

  // Go: Cue 3 at the output, its own Red 50% with the Mover at rest. The Why view of the red channel names Cue 3 and has no line "Palette": the Orange of Cue 1 does not stay.
  await press("Go");
  await expectOutput(ENGINE, debug, RED_HALF);
  await selectChannel(page, "1/81", "Strobe");
  await expectWhy(why, lines("1/81", "Strobe", 3));
  await expectOutput(ENGINE, debug, RED_HALF);

  // Back: Cue 2 at the output. The green channel names Cue 2 and Lime, and the pan names Cue 2 and Drums.
  await press("Back");
  await expectOutput(ENGINE, debug, LIME_DRUMS);
  await selectChannel(page, "1/1", "Mover");
  await expectWhy(why, lines("1/1", "Mover", 2, "Drums"));
  await selectChannel(page, "1/82", "Strobe");
  await expectWhy(why, lines("1/82", "Strobe", 2, "Lime"));

  // Back: Cue 1 at the output. The green channel stays selected and follows with no new press: Cue 1 and Orange again. The red channel names Cue 1 and Orange.
  await press("Back");
  await expectOutput(ENGINE, debug, ORANGE_ONLY);
  await expectWhy(why, lines("1/82", "Strobe", 1, "Orange"));
  await selectChannel(page, "1/81", "Strobe");
  await expectWhy(why, lines("1/81", "Strobe", 1, "Orange"));
  await expectOutput(ENGINE, debug, ORANGE_ONLY);

  // WHY-CHASE-CUE: stop Cue stack 1 with its button. Its Fade out is 0 s, so the output is at rest at once.
  await useLayout(page, "Show");
  await toggle(first, false);
  await expectOutput(ENGINE, debug, REST);

  // Set the Timing of Cue stack 1 to Chase timing in its options (A 54). Type the Fade in 0.4 s for Cue 2, the Hold 1.5 s for Cue 3 and the Fade out 2 s (A 40, A 49).
  // The Order is Loop, as for each new cue stack (A 52). Cue stack 1 does not start: the output is at rest.
  await inOptionsOfStack(page, async (options) => {
    const radio = options.getByRole("radiogroup", { name: "Timing", exact: true }).getByRole("radio", { name: "Chase timing", exact: true });
    await radio.click();
    await expect(radio).toHaveAttribute("aria-checked", "true");
    await typeTime(options.getByRole("group", { name: "Cue 2", exact: true }).getByLabel("Fade in", { exact: true }), "0.4");
    await typeTime(options.getByRole("group", { name: "Cue 3", exact: true }).getByLabel("Hold", { exact: true }), "1.5");
    await typeTime(options.getByLabel("Fade out", { exact: true }), FADE_OUT);
    await expect(options.getByRole("radiogroup", { name: "Order", exact: true }).getByRole("radio", { name: "Loop", exact: true })).toHaveAttribute("aria-checked", "true");
  });
  await expectOutput(ENGINE, debug, REST);

  const stop = page.getByRole("region", { name: "Running", exact: true }).getByRole("button", { name: "Stop", exact: true });
  /** Advances the engine time to `at`, in whole milliseconds. */
  const advanceTo = async (at: number) => clock.advance(Math.round(at - (await clock.now())));
  for (const { order, unit, cues } of ORDERS) {
    // Set the Order and the Time unit in the options of Cue stack 1. Cue stack 1 does not start: the output is at rest.
    await inOptionsOfStack(page, async (options) => {
      for (const [name, picked] of [["Order", order], ["Time unit", unit]]) {
        const radio = options.getByRole("radiogroup", { name, exact: true }).getByRole("radio", { name: picked, exact: true });
        expect(await radio.count(), `the options of Cue stack 1 have ${picked} in the setting ${name}`).toBe(1);
        await radio.click();
        await expect(radio).toHaveAttribute("aria-checked", "true");
      }
    });
    // In Beats, 1000 of the times of the cues is 1 beat.
    const pace = unit === "Beats" ? TEMPO / 60 : 1;
    await expectOutput(ENGINE, debug, REST);

    // Start Cue stack 1 with its button. The red channel of the Strobe stays selected. In the Hold of each cue the output has the values of the cue, and the Why view names
    // the cue and its palette with no new press: Orange for Cue 1, Lime for Cue 2 also with the red at 0, and no line "Palette" for Cue 3. In the order Random the cue comes from the output.
    await useLayout(page, "Show");
    await toggle(first, true);
    let at = await clock.now();
    let cue = 1;
    for (const step of cues) {
      await useLayout(page, "Patch");
      await advanceTo(at + READ_MS / pace);
      cue = step === AT_OUTPUT ? cueAt((await litAt(ENGINE)).lit) : step;
      await expectWhy(why, lines("1/81", "Strobe", cue, CHASE[cue - 1].palette));
      await expectOutput(ENGINE, debug, CHASE[cue - 1].lit);
      at += CHASE[cue - 1].ms / pace;
    }
    const before = await clock.now();

    if (order === "One time") {
      // One time: after the Hold of Cue 3, Cue stack 1 stops by itself with its Fade out (A 52). Half of the Fade out later the output still fades from Cue 3,
      // and the Why view names Cue 3 with no line "Palette".
      await useLayout(page, "Patch");
      await advanceTo(at + FADE_OUT_MS / 2);
      await expectWhy(why, lines("1/81", "Strobe", cue));
      // The connection becomes slow: the next answer to Why stays on its way until the Fade out ends and the output is at rest. When that late answer comes, the Why view
      // asks again for the picture that came in the meantime, so it gives its home line with no new press and no new engine frame.
      slow.hold();
      await clock.advance(await framePeriod(ENGINE));
      await afterEmitted(slow.events, "held", slow.holding).toBe(true);
      await advanceTo(at + FADE_OUT_MS + (await framePeriod(ENGINE)));
      // The connection of the page holds an answer: the page has an open request, so the wait is for the answer of the engine to each command of the test only.
      await afterAnswered(() => litAt(ENGINE)).toEqual({ first: 1, full: true, lit: REST });
      const ended = await clock.now();
      slow.release();
      await expect(why.getByText(HOME_LINE, { exact: true })).toHaveCount(1);
      expect(await clock.now(), "the Why view gives its home line with no new engine frame").toBe(ended);
      // The debug mode of the output asks for the DMX values again only at a new picture. Thus the engine time moves on 1 frame period before the test reads the debug mode.
      await clock.advance(await framePeriod(ENGINE));
    } else {
      // Press Stop in Running in the Hold of the cue: Running removes Cue stack 1 at once, and the output fades out from the cue (A 40). Half of the Fade out later
      // the cue stack is past the end of that cue in its chase, but the output still fades from that cue. The Why view names that cue and its palette.
      await useLayout(page, "Show");
      await stop.click();
      await expect(stop).toHaveCount(0);
      await useLayout(page, "Patch");
      await clock.advance(FADE_OUT_MS / 2);
      await expectWhy(why, lines("1/81", "Strobe", cue, CHASE[cue - 1].palette));
      // After the Fade out no cue stack controls the red channel: the Why view gives its home line with no new press.
      await clock.advance(FADE_OUT_MS / 2 + (await framePeriod(ENGINE)));
      await expect(why.getByText(HOME_LINE, { exact: true })).toHaveCount(1);
    }

    // Each frame of the Fade out goes in a straight line from the cue that the Why view named to 0. The output is at rest, and Cue stack 1 is stopped.
    for (const checked of fadeOutChecks(recording.read(), device.name, before, CHASE[cue - 1])) check(checked);
    await expectOutput(ENGINE, debug, REST);
    await useLayout(page, "Show");
    await expect(first).toHaveAttribute("aria-pressed", "false");
  }

  // WHY-REFER-CUE: set the Order of Cue stack 1 to Loop again. Cue stack 1 does not start: the output is at rest.
  await inOptionsOfStack(page, async (options) => {
    const radio = options.getByRole("radiogroup", { name: "Order", exact: true }).getByRole("radio", { name: "Loop", exact: true });
    await radio.click();
    await expect(radio).toHaveAttribute("aria-checked", "true");
  });
  await expectOutput(ENGINE, debug, REST);

  // Record Cue stack 2: the Strobe at its own Red 20%, 51 at 1/81, with no palette. Record makes Cue stack 2 on the free cell column 2, row 1, and it runs.
  // Its button stops it: its Fade out is 0 s, so the output is at rest at once.
  const second = execute.getByRole("grid").getByRole("button", { name: /^Cue stack 2\b/ });
  const cellTwo = execute.getByRole("grid").getByRole("gridcell", { name: "Column 2, row 1", exact: true });
  await useLayout(page, "Programmer");
  await toggle(strobe, true);
  await faderTo(programmer, "Red", 20);
  await expectOutput(ENGINE, debug, RED_LOW);
  await useLayout(page, "Programmer");
  await programmer.getByRole("button", { name: "Record", exact: true }).click();
  await expect(strobe).toHaveAttribute("aria-pressed", "false");
  await useLayout(page, "Show");
  await expect(cellTwo.getByRole("button", { name: /^Cue stack 2\b/ })).toHaveCount(1);
  await expect(second).toHaveAttribute("aria-pressed", "true");
  await expectOutput(ENGINE, debug, RED_LOW);
  await useLayout(page, "Show");
  await toggle(second, false);
  await expectOutput(ENGINE, debug, REST);

  // In the options of Cue stack 2, set Cue timing and pick Cue stack 1 in the list "Refer to cue stack" (A 59): Cue stack 2 gets Cue 2, which refers to Cue stack 1.
  // The group of Cue 2 shows "Cue stack 1". Cue stack 2 does not start: the output is at rest.
  await inOptionsOfStack(page, async (options) => {
    const radio = options.getByRole("radiogroup", { name: "Timing", exact: true }).getByRole("radio", { name: "Cue timing", exact: true });
    await radio.click();
    await expect(radio).toHaveAttribute("aria-checked", "true");
    await options.getByRole("combobox", { name: /^Refer to cue stack/ }).click();
    await options.getByRole("option", { name: "Cue stack 1", exact: true }).click();
    await expect(options.getByRole("option")).toHaveCount(0);
    await expect(options.getByRole("group", { name: "Cue 2", exact: true })).toContainText("Cue stack 1");
  }, 2);
  await expectOutput(ENGINE, debug, REST);

  // Start Cue stack 2 with its button: Cue 1 with its own Red 20%. The red channel of the Strobe stays selected. The Why view names the button of Cue stack 2
  // in column 2, row 1, Cue stack 2 and Cue 1, and it has no line "Palette".
  await useLayout(page, "Show");
  const secondOn = await starting(clock, () => toggle(second, true));
  await expect(cellTwo.getByRole("group", { name: "Active cue", exact: true })).toHaveText("Cue 1");
  await expectOutput(ENGINE, debug, RED_LOW);
  await expectWhy(why, lines("1/81", "Strobe", 1, undefined, 2));

  // Press Go in the cell of Cue stack 2: the active cue is Cue 2, which plays Cue stack 1 from its Cue 1, from cue to cue on time with the Fade in and the Hold of each cue,
  // in the order Loop (A 60). The button of Cue stack 1 stays off, so the button of Cue stack 2 is the playing button.
  // In the Hold of each cue of Cue stack 1, the output has the values of that cue, and the Why view of the red channel follows with no new press: the playing button of
  // Cue stack 2 as the playback, the inner Cue stack 1, its cue at the output and the palette of that cue. Orange for Cue 1, Lime for Cue 2, and no line "Palette" for Cue 3.
  // The Why view gets the playback and the cue stack from the answer of the engine, so the answer names the playing button and the inner cue stack apart.
  await useLayout(page, "Show");
  await cellTwo.getByRole("button", { name: "Go", exact: true }).click();
  await expect(cellTwo.getByRole("group", { name: "Active cue", exact: true })).toHaveText("Cue 2");
  await expect(first).toHaveAttribute("aria-pressed", "false");
  await expect(second).toHaveAttribute("aria-pressed", "true");
  /** The name of Cue `cue` of Cue stack 1 in the list of sources, with its palette. */
  const chaseSource = (cue: number) => [`Cue stack 1, Cue ${cue}`, ...[CHASE[cue - 1].palette].flatMap((palette) => (palette ? [`Palette ${palette}`] : []))].join(", ");
  let from = await clock.now();
  for (const cue of [1, 2, 3, 1]) {
    await useLayout(page, "Patch");
    await advanceTo(from + READ_MS);
    await expectWhy(why, lines("1/81", "Strobe", cue, CHASE[cue - 1].palette, 2, 1));
    await expectSources(page, clock, "Red", [{ ...stackLine(1, REASON.only.wins, secondOn, cue), source: chaseSource(cue), by: "Cue stack 2, Cue 2" }, HOME_BELOW]);
    await expectOutput(ENGINE, debug, CHASE[cue - 1].lit);
    from += CHASE[cue - 1].ms;
  }
  await useLayout(page, "Show");
  await expect(cellTwo.getByRole("group", { name: "Active cue", exact: true })).toHaveText("Cue 2");
  await expect(first).toHaveAttribute("aria-pressed", "false");
  await expect(second).toHaveAttribute("aria-pressed", "true");

  // Stop Cue stack 2 with its button. 2 s later, the longest Fade out of Cue stack 1 and Cue stack 2, no cue stack controls the red channel:
  // the Why view gives its home line with no new press, and the output is at rest.
  await toggle(second, false);
  await useLayout(page, "Patch");
  await clock.advance(FADE_OUT_MS);
  await expect(why.getByText(HOME_LINE, { exact: true })).toHaveCount(1);
  await expectOutput(ENGINE, debug, REST);

  // WHY-SOURCES: with Stay, Stop in the Hold of Cue 2 keeps Cue stack 1 at the output. No control of the desk sends the other end, so the test sends it.
  expect(await send(ENGINE, { SetOtherEnd: { other_end: "Stay" } })).toBe("Accepted");
  await useLayout(page, "Show");
  const keptOn = await starting(clock, () => toggle(first, true));
  await advanceTo(keptOn.to + CHASE[0].ms + READ_MS);
  await useLayout(page, "Show");
  await stop.click();
  // The chase would now be in the Hold of Cue 3, but the output keeps Cue 2.
  await clock.advance(CHASE[1].ms);
  await expectOutput(ENGINE, debug, LIME_DRUMS);
  await expectSources(page, clock, "Red", [{ ...stackLine(1, REASON.only.wins, keptOn, 2), source: chaseSource(2) }, HOME_BELOW]);
  // Cue stack 2 on the level High gives the Strobe its Red 20%, with the green at 0. 5 s later the chase of Cue stack 1 would be in another cue: its line still names Cue 2, and its time goes on.
  await inOptionsOfStack(page, (options) => priorityLevel(options, "High"), 2);
  await useLayout(page, "Show");
  const highOn = await starting(clock, () => toggle(second, true));
  const KEPT_BELOW: Lit = { ...LIME_DRUMS, ...RED_LOW };
  delete KEPT_BELOW["1/82"];
  for (const later of [0, 5000]) {
    if (later > 0) await clock.advance(later);
    await expectOutput(ENGINE, debug, KEPT_BELOW);
    await expectSources(page, clock, "Red", [stackLine(2, REASON.priority.wins, highOn), { ...stackLine(1, REASON.priority.loses, keptOn, 2), source: chaseSource(2) }, HOME_BELOW]);
  }
  expect(await send(ENGINE, { SetOtherEnd: { other_end: "Reveal" } })).toBe("Accepted");
  await expectOutput(ENGINE, debug, RED_LOW);
  await expectSources(page, clock, "Red", [stackLine(2, REASON.only.wins, highOn), HOME_BELOW]);
  await useLayout(page, "Show");
  await toggle(second, false);
  await expectOutput(ENGINE, debug, REST);

  // Record Cue stack 3: the Mover at full with Gobo 3, 27 at 1/9. Its Fade out is 2 s. In the middle of its Fade out the dimmer still fades, and the gobo is at its home value.
  await useLayout(page, "Programmer");
  await toggle(mover, true);
  await faderTo(programmer, "Intensity", 100);
  await showAttribute(page, "Beam");
  await programmer.getByRole("radiogroup", { name: "Static gobo", exact: true }).getByRole("radio", { name: "Gobo 3", exact: true }).click();
  const MOVER_GOBO: Lit = { ...REST, ...RIGS.garage.head.full, "1/9": 27 };
  await expectOutput(ENGINE, debug, MOVER_GOBO);
  await useLayout(page, "Programmer");
  const thirdOn = await starting(clock, async () => {
    await programmer.getByRole("button", { name: "Record", exact: true }).click();
    await expect(mover).toHaveAttribute("aria-pressed", "false");
  });
  await inOptionsOfStack(page, (options) => typeTime(options.getByLabel("Fade out", { exact: true }), FADE_OUT), 3);
  await expectOutput(ENGINE, debug, MOVER_GOBO);
  for (const [channel, name] of [["1/6", "Spot: Dimmer"], ["1/9", "Static gobo"]]) {
    await selectChannel(page, channel, "Mover");
    await expectSources(page, clock, name, [stackLine(3, REASON.only.wins, thirdOn), HOME_BELOW]);
  }
  await useLayout(page, "Show");
  await toggle(execute.getByRole("grid").getByRole("button", { name: /^Cue stack 3\b/ }), false);
  await clock.advance(FADE_OUT_MS / 2);
  expect(Object.keys((await litAt(ENGINE)).lit), "in the Fade out the dimmers fade, and the gobo is at its home value").toEqual(["1/6", "1/14", "1/21"]);
  await expectSources(page, clock, "Static gobo", [HOME_ALONE]);
  await selectChannel(page, "1/6", "Mover");
  await expectSources(page, clock, "Spot: Dimmer", [stackLine(3, REASON.only.wins, thirdOn), HOME_BELOW]);
  await clock.advance(FADE_OUT_MS / 2 + (await framePeriod(ENGINE)));
  await expectSources(page, clock, "Spot: Dimmer", [HOME_ALONE]);
  await expectOutput(ENGINE, debug, REST);

  // The dimmer of the UV wash at 200 in Channels, with the Grand Master at 50%: 100 at the output. In the Fade of its Release the desk does not know the value before the Grand Master.
  const byteAt = (channel: string) => async () => (await litAt(ENGINE)).lit[channel] ?? 0;
  const uv = fixtures.getByRole("button", { name: "UV wash", exact: true });
  await grandMasterTo(page, 50);
  await useLayout(page, "Programmer");
  await toggle(uv, true);
  const rawOn = await starting(clock, () => setChannels(page, "1", 200));
  await expectOutput(ENGINE, debug, { ...REST, "1/27": 100 });
  await selectChannel(page, "1/27", "UV wash");
  await expectSources(page, clock, "Dimmer", [programmerLine(rawOn), HOME_BELOW]);
  await expectMasters(page, [{ name: "Grand Master", percent: 50, values: [200, 100] }], byteAt("1/27"));
  await useLayout(page, "Programmer");
  const fade = programmer.getByRole("textbox", { name: "Fade", exact: true });
  await typeTime(fade, FADE_OUT);
  await release();
  await useLayout(page, "Patch");
  await clock.advance(FADE_OUT_MS / 2);
  await expectSources(page, clock, "Dimmer", [programmerLine(rawOn), HOME_BELOW]);
  await expectMasters(page, [{ name: "Grand Master", percent: 50 }], byteAt("1/27"));
  await clock.advance(FADE_OUT_MS / 2 + (await framePeriod(ENGINE)));
  await expectSources(page, clock, "Dimmer", [HOME_ALONE]);
  await expectMasters(page, [{ name: "Grand Master", percent: 50, values: [0, 0] }], byteAt("1/27"));
  await useLayout(page, "Programmer");
  await typeTime(fade, "0");

  // A value of 200 on 1/100, which has no fixture: the Grand Master at 50% does not change it, and Blackout does. The desk has no control for such a channel, so the test sends the value.
  const free = { universe: 1, address: 100 };
  const freeOn = await starting(clock, async () => expect(await send(ENGINE, { SetChannel: { channel: free, value: 200 } })).toBe("Accepted"));
  await expectOutput(ENGINE, debug, { ...REST, "1/100": 200 });
  await pressChannel(page, "1/100");
  await expectSources(page, clock, undefined, [programmerLine(freeOn), HOME_BELOW]);
  await expectMasters(page, [], byteAt("1/100"));
  await blackout(page, true);
  await expectOutput(ENGINE, debug, RIGS.garage.dark);
  await expectMasters(page, [{ name: "Blackout", values: [200, 0] }], byteAt("1/100"));
  await blackout(page, false);
  await expectOutput(ENGINE, debug, { ...REST, "1/100": 200 });
});
