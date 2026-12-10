import { expect, test } from "../engine";
import type { Locator, Page } from "@playwright/test";
import { createSocket } from "node:dgram";
import { send, sent } from "../api";

const OUTPUT = 12;

/** Each channel of universe 1 that is not 0, with its value, for example { "1/21": 5 }. */
type Lit = Record<string, number>;

const litOf = (channels: number[]): Lit => Object.fromEntries(channels.flatMap((value, at): [string, number][] => (value > 0 ? [[`1/${at + 1}`, value]] : [])));

/** The output at rest: only the colour macro of the Mover, 5 at 1/21. */
const REST: Lit = { "1/21": 5 };
/** The UV wash of the garage rig (Q58) has its dimmer at 1/27: 50% gives 128. */
const UV_HALF: Lit = { ...REST, "1/27": 128 };
/** The UV wash at full, 255 at 1/27, and the Mover at full: its intensity sets its two dimmer channels, Spot at 1/6 and Wash at 1/14. */
const ALL_FULL: Lit = { ...REST, "1/6": 255, "1/14": 255, "1/27": 255 };
/** The High cue stack has control of the UV wash at 50%, 128 at 1/27. It does not set the Mover, so the Normal cue stack keeps it at full. */
const HIGH_OVER_NORMAL: Lit = { ...ALL_FULL, "1/27": 128 };
/** The Strobe has Red at 1/81 and no dimmer channel, so Red 50% goes to the output unchanged (A 19): 128 at 1/81. */
const STROBE_HALF: Lit = { ...HIGH_OVER_NORMAL, "1/81": 128 };
/** The Strobe at Red 100%: 255 at 1/81. */
const STROBE_FULL: Lit = { ...HIGH_OVER_NORMAL, "1/81": 255 };

/** The debug mode of the output (Q50): each channel of universe 1 that is not 0. */
async function litAt(engine: string) {
  const { first, bytes } = await sent(engine, OUTPUT);
  return { first, full: bytes.length >= 512, lit: litOf(bytes) };
}

/** Checks the debug mode in the UI: each channel of `lit` with its value, and no other channel that is not 0. */
async function expectLit(debug: Locator, lit: Lit) {
  await expect(debug.locator("[data-channel]")).toHaveCount(Object.keys(lit).length);
  for (const [channel, value] of Object.entries(lit)) await expect(debug.locator(`[data-channel="${channel}"]`)).toHaveAttribute("data-value", String(value));
}

/** Checks the output at `engine` and the debug mode in the UI: `lit`. */
async function expectOutput(engine: string, debug: Locator, lit: Lit) {
  await expect.poll(() => litAt(engine)).toEqual({ first: 1, full: true, lit });
  await expectLit(debug, lit);
}

/** Moves the fader `name` of the programmer to `to`: End, then PageDown in steps of 10. Each step waits for the value that the programmer holds. */
async function faderTo(programmer: Locator, name: string, to: number) {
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

/** Turns on the debug mode of the DDP output to `to` in the output list. */
async function debugOf(page: Page, to: string) {
  const line = page.getByTestId("outputs").getByRole("listitem").filter({ hasText: `DDP to ${to}` });
  await line.getByRole("button", { name: "Debug" }).click();
  const debug = line.getByTestId(`debug-${OUTPUT}`);
  await expect(debug).toHaveCount(1);
  return debug;
}

/** In the programmer, presses the button of each fixture of `fixtures`, moves the fader `fader` to `percent` and presses Record. Before Record the output sends `lit`. */
async function recordCue(page: Page, engine: string, debug: Locator, fixtures: string[], fader: string, percent: number, lit: Lit) {
  const programmer = page.getByRole("region", { name: "Programmer" });
  const buttons = fixtures.map((fixture) => programmer.getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: fixture, exact: true }));
  for (const button of buttons) await toggle(button, true);
  await faderTo(programmer, fader, percent);
  await expectOutput(engine, debug, lit);
  await programmer.getByRole("button", { name: "Record", exact: true }).click();
  for (const button of buttons) await expect(button).toHaveAttribute("aria-pressed", "false");
}

/** Selects `level` in the choice "Priority level" of the options of a cue stack, and checks that only `level` is selected. */
async function priorityLevel(options: Locator, level: "Low" | "Normal" | "High") {
  const choice = options.getByRole("radiogroup", { name: "Priority level", exact: true });
  await choice.getByRole("radio", { name: level, exact: true }).click();
  for (const each of ["Low", "Normal", "High"]) await expect(choice.getByRole("radio", { name: each, exact: true })).toHaveAttribute("aria-checked", String(each === level));
}

/** The lines of the Why view (A 28): the channel, its fixture, and the playback, the cue stack and the cue that give the channel its value at the output. */
type Why = { Channel: string; Fixture: string; Playback: string; "Cue stack": string; Cue: string };

/** Checks each line of the Why view: the element with the label of the line has the text of the line. */
async function expectWhy(why: Locator, lines: Why) {
  for (const [label, text] of Object.entries(lines)) await expect(why.getByLabel(label, { exact: true })).toHaveText(text);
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
// The decision for a missing decision, which the build agent adds to DECISIONS.md. The glossary has each word of the Why view, so it gets no new term.
// (A 28) A press on a cell of a fixture on the universe grid also selects the channel of that cell, because the grid has one cell for each channel.
// The toggle button "Why" in the Patch opens and closes the Why view of the selected channel: the region "Why". The view has the lines "Channel", "Fixture",
// "Playback", "Cue stack" and "Cue", for example "1/27", "UV wash", "Button in column 1, row 1", "Cue stack 1" and "Cue 1". The element of each line
// has the label of the line, for example with aria-label, and its text is the value. A cue has the name "Cue" and its number in its cue stack.
// The lines name the cue stack that has control of the channel at the output now: first by priority level, then by HTP or LTP. The view follows the output live,
// and a press on another cell shows that channel.
test("select a channel of a fixture on the universe grid and press Why: the Why view shows the playback, the cue stack and the cue that give the channel its DMX value. When two cue stacks set the channel, it shows the cue stack that has control at the output: the latest with the higher intensity, the High cue stack, and the latest for colour", { tag: ["@WHY-CHANNEL"] }, async ({ page, engine: ENGINE }) => {
  const udp = createSocket("udp4");
  await new Promise<void>((bound) => udp.bind(0, "127.0.0.1", bound));
  const to = `127.0.0.1:${udp.address().port}`;
  try {
    await page.goto(`/?engine=ws://${ENGINE}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");

    // The output of OUT-DDP, set before the item, in debug mode. The output is at rest.
    expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: to, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: null } })).toBe("Accepted");
    const debug = await debugOf(page, to);
    await expectOutput(ENGINE, debug, REST);

    const execute = page.getByRole("region", { name: "Execute", exact: true });
    const grid = execute.getByRole("grid");
    const buttonOf = (name: string) => grid.getByRole("button", { name: new RegExp(`^${name}\\b`) });
    const cellOf = (column: number, row: number) => grid.getByRole("gridcell", { name: `Column ${column}, row ${row}`, exact: true });
    const patch = page.getByRole("region", { name: "Patch" });
    const channelOf = (channel: string) => patch.getByRole("grid", { name: "Universe 1", exact: true }).getByRole("gridcell", { name: channel, exact: true });
    const whyButton = patch.getByRole("button", { name: "Why", exact: true });
    const why = page.getByRole("region", { name: "Why", exact: true });

    // Record the UV wash at 50%: Cue stack 1, with its button on column 1, row 1 (A 22). It runs, and the output sends 128 at 1/27.
    await recordCue(page, ENGINE, debug, ["UV wash"], "Intensity", 50, UV_HALF);
    const first = buttonOf("Cue stack 1");
    await expect(cellOf(1, 1).getByRole("button", { name: /^Cue stack 1\b/ })).toHaveCount(1);
    await expect(first).toHaveAttribute("aria-pressed", "true");
    await expectOutput(ENGINE, debug, UV_HALF);

    // Press the cell 1/27 of the UV wash on the universe grid: it selects the UV wash and its channel 1/27 (A 7, A 28). The Why view is not open yet.
    const uvDimmer = channelOf("1/27");
    await expect(uvDimmer).toHaveAttribute("data-fixture", "UV wash");
    await uvDimmer.click();
    await expect(uvDimmer).toHaveAttribute("aria-selected", "true");
    await expect(whyButton).toHaveAttribute("aria-pressed", "false");
    await expect(why).toHaveCount(0);

    // Press Why: the Why view shows that the button on column 1, row 1 plays Cue 1 of Cue stack 1, which gives 1/27 its value. The output does not change.
    await toggle(whyButton, true);
    await expect(why).toHaveCount(1);
    await expectWhy(why, { Channel: "1/27", Fixture: "UV wash", Playback: "Button in column 1, row 1", "Cue stack": "Cue stack 1", Cue: "Cue 1" });
    await expectOutput(ENGINE, debug, UV_HALF);

    // Record the UV wash and the Mover at full: Cue stack 2, with its button on column 2, row 1. Cue stack 1 still runs, so two cue stacks set 1/27.
    // Cue stack 2 started last with the higher intensity, so it has control (Q24, M17): 255 at 1/27, 1/6 and 1/14. The Why view follows the output (A 28).
    await recordCue(page, ENGINE, debug, ["UV wash", "Mover"], "Intensity", 100, ALL_FULL);
    const second = buttonOf("Cue stack 2");
    await expect(cellOf(2, 1).getByRole("button", { name: /^Cue stack 2\b/ })).toHaveCount(1);
    await expect(second).toHaveAttribute("aria-pressed", "true");
    await expect(first).toHaveAttribute("aria-pressed", "true");
    await expectOutput(ENGINE, debug, ALL_FULL);
    await expectWhy(why, { Channel: "1/27", Fixture: "UV wash", Playback: "Button in column 2, row 1", "Cue stack": "Cue stack 2", Cue: "Cue 1" });

    // Stop Cue stack 2: Cue stack 1 gets control of 1/27 again, 128. The Why view names Cue stack 1 with no new press on Why.
    await toggle(second, false);
    await expectOutput(ENGINE, debug, UV_HALF);
    await expectWhy(why, { Channel: "1/27", Fixture: "UV wash", Playback: "Button in column 1, row 1", "Cue stack": "Cue stack 1", Cue: "Cue 1" });

    // Start Cue stack 2 again: it is the latest with the higher intensity, 255 at 1/27. The Why view names Cue stack 2.
    await toggle(second, true);
    await expectOutput(ENGINE, debug, ALL_FULL);
    await expectWhy(why, { Channel: "1/27", Fixture: "UV wash", Playback: "Button in column 2, row 1", "Cue stack": "Cue stack 2", Cue: "Cue 1" });

    // Stop both cue stacks: the output is at rest.
    await toggle(first, false);
    await toggle(second, false);
    await expectOutput(ENGINE, debug, REST);

    // Press Move, the button of Cue stack 2, and the free cell on column 3, row 2 (A 23): the button goes there, and column 2, row 1 is free.
    const move = execute.getByRole("button", { name: "Move", exact: true });
    await toggle(move, true);
    await second.click();
    await expect(second).toHaveAttribute("aria-pressed", "false");
    await cellOf(3, 2).click();
    await expect(move).toHaveAttribute("aria-pressed", "false");
    await expect(cellOf(3, 2).getByRole("button", { name: /^Cue stack 2\b/ })).toHaveCount(1);
    await expect(cellOf(2, 1).getByRole("button")).toHaveCount(0);
    await expectOutput(ENGINE, debug, REST);

    // Press "Cue stack options", then the button of Cue stack 1, and set its priority level to High (A 27, M16). Press "Cue stack options" again to close the options.
    // The cue stack does not start: the output is at rest.
    const optionsButton = execute.getByRole("button", { name: "Cue stack options", exact: true });
    await toggle(optionsButton, true);
    await first.click();
    const options = page.getByLabel("Options of Cue stack 1", { exact: true });
    await expect(options).toHaveCount(1);
    await priorityLevel(options, "High");
    await toggle(optionsButton, false);
    await expect(options).toHaveCount(0);
    await expect(first).toHaveAttribute("aria-pressed", "false");
    await expectOutput(ENGINE, debug, REST);

    // Start the High cue stack, Cue stack 1: 128 at 1/27. The Why view names Cue stack 1.
    await toggle(first, true);
    await expectOutput(ENGINE, debug, UV_HALF);
    await expectWhy(why, { Channel: "1/27", Fixture: "UV wash", Playback: "Button in column 1, row 1", "Cue stack": "Cue stack 1", Cue: "Cue 1" });

    // Start the Normal cue stack, Cue stack 2, after it. Its intensity is higher and it started last, but the High cue stack has control of the UV wash (M15):
    // 128 at 1/27. The Why view still names Cue stack 1.
    await toggle(second, true);
    await expectOutput(ENGINE, debug, HIGH_OVER_NORMAL);
    await expectWhy(why, { Channel: "1/27", Fixture: "UV wash", Playback: "Button in column 1, row 1", "Cue stack": "Cue stack 1", Cue: "Cue 1" });

    // Press the cell 1/14, the dimmer of the Wash of the Mover: the Why view shows that channel (A 28). Only the Normal cue stack sets the Mover, so it names
    // Cue stack 2 on its new cell, column 3, row 2. The press does not change the output.
    const washDimmer = channelOf("1/14");
    await expect(washDimmer).toHaveAttribute("data-fixture", "Mover");
    await washDimmer.click();
    await expect(washDimmer).toHaveAttribute("aria-selected", "true");
    await expectWhy(why, { Channel: "1/14", Fixture: "Mover", Playback: "Button in column 3, row 2", "Cue stack": "Cue stack 2", Cue: "Cue 1" });
    await expectOutput(ENGINE, debug, HIGH_OVER_NORMAL);

    // Record the Strobe at Red 50%: Cue stack 3. Column 2, row 1 is free, so its button goes there (A 22). It runs: 128 at 1/81.
    await recordCue(page, ENGINE, debug, ["Strobe"], "Red", 50, STROBE_HALF);
    const third = buttonOf("Cue stack 3");
    await expect(cellOf(2, 1).getByRole("button", { name: /^Cue stack 3\b/ })).toHaveCount(1);
    await expect(third).toHaveAttribute("aria-pressed", "true");
    await expectOutput(ENGINE, debug, STROBE_HALF);

    // Record the Strobe at Red 100%: Cue stack 4, on the next free cell, column 3, row 1. Cue stack 3 still runs, so two cue stacks set 1/81.
    // Cue stack 4 is the latest, so it has control of the colour (Q24, M17): 255 at 1/81.
    await recordCue(page, ENGINE, debug, ["Strobe"], "Red", 100, STROBE_FULL);
    const fourth = buttonOf("Cue stack 4");
    await expect(cellOf(3, 1).getByRole("button", { name: /^Cue stack 4\b/ })).toHaveCount(1);
    await expect(fourth).toHaveAttribute("aria-pressed", "true");
    await expect(third).toHaveAttribute("aria-pressed", "true");
    await expectOutput(ENGINE, debug, STROBE_FULL);

    // Press the cell 1/81, the red channel of the Strobe: the Why view names Cue stack 4 on column 3, row 1.
    const strobeRed = channelOf("1/81");
    await expect(strobeRed).toHaveAttribute("data-fixture", "Strobe");
    await strobeRed.click();
    await expect(strobeRed).toHaveAttribute("aria-selected", "true");
    await expectWhy(why, { Channel: "1/81", Fixture: "Strobe", Playback: "Button in column 3, row 1", "Cue stack": "Cue stack 4", Cue: "Cue 1" });
    await expectOutput(ENGINE, debug, STROBE_FULL);

    // Stop Cue stack 3: Cue stack 4 keeps control, 255 at 1/81. Start Cue stack 3 again: it is now the latest (M17), so it has control with the lower value,
    // 128 at 1/81. The Why view names Cue stack 3 on column 2, row 1.
    await toggle(third, false);
    await expectOutput(ENGINE, debug, STROBE_FULL);
    await expectWhy(why, { Channel: "1/81", Fixture: "Strobe", Playback: "Button in column 3, row 1", "Cue stack": "Cue stack 4", Cue: "Cue 1" });
    await toggle(third, true);
    await expectOutput(ENGINE, debug, STROBE_HALF);
    await expectWhy(why, { Channel: "1/81", Fixture: "Strobe", Playback: "Button in column 2, row 1", "Cue stack": "Cue stack 3", Cue: "Cue 1" });

    // Press Why again: the Why view closes. The output does not change.
    await toggle(whyButton, false);
    await expect(why).toHaveCount(0);
    await expectOutput(ENGINE, debug, STROBE_HALF);
  } finally {
    udp.close();
  }
});
