import { expect, test, type Clock, type Recorder } from "../engine";
import type { Locator, Page } from "@playwright/test";
import { copyFileSync, readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { framePeriod, send, sent } from "../api";
import { expectFade, expectNoDroppedFrames, expectValue, timeOf, type Checked } from "../checks";
import type { Frame } from "../frames";
import { boxOf, inStrip, programmerOf, showFader, useLayout } from "../layout";
import { afterEngine, afterFile } from "../settled";

const OUTPUT = 1;
/** The Fade out of Cue stack 1: the text in the field "Fade out", and the time in milliseconds. */
const FADE_OUT = "1";
const FADE_OUT_MS = 1000;
/** The name of the solo group of Cue stack 1 and Cue stack 2 (A 48). */
const SOLO_GROUP = "Front";

/** Each channel of universe 1 that is not 0, with its value, for example { "1/21": 5 }. */
type Lit = Record<string, number>;

const litOf = (channels: number[]): Lit => Object.fromEntries(channels.flatMap((value, at): [string, number][] => (value > 0 ? [[`1/${at + 1}`, value]] : [])));

/** The output at rest: the colour macro of the Mover, 5 at 1/21. */
const REST: Lit = { "1/21": 5 };
/** The home value of Green of the Mover, 51 at 1/17. It is the value of the output when no cue stack and no programmer value controls the channel. */
const HOME_GREEN = 51;
/** The output at the home values: Green of the Mover at 51 and the colour macro at 5. */
const HOME: Lit = { "1/17": HOME_GREEN, "1/21": 5 };
/** Cue stack 1: the UV wash at full, 255 at its dimmer at 1/27. */
const UV: Lit = { "1/27": 255 };
/** Cue stack 2: the Mover at full, 255 at its two dimmer channels, Spot at 1/6 and Wash at 1/14. */
const MOVER: Lit = { "1/6": 255, "1/14": 255 };
/** The programmer: the Ball at full, 255 at its master dimmer at 1/36. */
const BALL: Lit = { "1/36": 255 };

/** The debug mode of the output (Q50): each channel of universe 1 that is not 0. */
async function litAt(engine: string) {
  const { first, bytes } = await sent(engine, OUTPUT);
  return { first, full: bytes.length >= 512, lit: litOf(bytes) };
}

/** Checks the debug mode in the UI: each channel of `lit` with its value, and no other channel that is not 0. */
async function expectLit(debug: Locator, lit: Lit) {
  await useLayout(debug.page(), "Outputs");
  await expect(debug.locator("[data-channel]")).toHaveCount(Object.keys(lit).length);
  for (const [channel, value] of Object.entries(lit)) await expect(debug.locator(`[data-channel="${channel}"]`)).toHaveAttribute("data-value", String(value));
}

/** Checks the output at `engine` and the debug mode in the UI: `lit`. */
async function expectOutput(engine: string, debug: Locator, lit: Lit) {
  await afterEngine(() => litAt(engine)).toEqual({ first: 1, full: true, lit });
  await expectLit(debug, lit);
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

/** Presses the toggle button `button` and checks that it is then `pressed`. */
async function toggle(button: Locator, pressed: boolean) {
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", String(pressed));
}

/** The button of the cue stack `name` on the grid of Execute. Its name starts with the name of the cue stack. */
const buttonOf = (page: Page, name: string) => page.getByRole("region", { name: "Execute", exact: true }).getByRole("grid").getByRole("button", { name: new RegExp(`^${name}\\b`) });

/** In the programmer, presses the button of `fixture` and moves its Intensity to full. */
async function full(page: Page, fixture: string) {
  await useLayout(page, "Programmer");
  const programmer = programmerOf(page);
  await toggle(programmer.getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: fixture, exact: true }), true);
  await showFader(programmer.page(), "Intensity");
  const intensity = programmer.getByRole("slider", { name: "Intensity", exact: true });
  await intensity.focus();
  await intensity.press("End");
  await expect(intensity).toHaveAttribute("aria-valuenow", await intensity.getAttribute("aria-valuemax") ?? "");
}

/** Puts `fixture` at full in the programmer and presses Record. The new cue stack `name` starts, and the output does not change (M12). */
async function record(page: Page, engine: string, debug: Locator, fixture: string, lit: Lit, name: string) {
  await full(page, fixture);
  await expectOutput(engine, debug, lit);
  await useLayout(page, "Programmer");
  await programmerOf(page).getByRole("button", { name: "Record", exact: true }).click();
  await useLayout(page, "Show");
  await expect(buttonOf(page, name)).toHaveAttribute("aria-pressed", "true");
  await expectOutput(engine, debug, lit);
}

/** The fader of the cue stack `name` on the grid of Execute. It has the name of the cue stack (A 44). */
const faderOf = (page: Page, name: string) => page.getByRole("region", { name: "Execute", exact: true }).getByRole("grid").getByRole("slider", { name, exact: true });

/** The options of the cue stack `name`. They show after a press on "Cue stack options" and on the button or the fader of the cue stack. */
const optionsOf = (page: Page, name: string) => page.getByRole("region", { name: `Options of ${name}`, exact: true });

/** The field "Solo group" in the options of the cue stack `name` (A 48). */
const soloGroupOf = (page: Page, name: string) => optionsOf(page, name).getByLabel("Solo group", { exact: true });

/** In the options of the cue stack `name`, which show, checks that the field "Solo group" is empty, as for each new cue stack, then types `group` and presses Enter (A 48). */
async function typeSoloGroup(page: Page, name: string, group: string) {
  await useLayout(page, "Show");
  const field = soloGroupOf(page, name);
  await expect(field).toHaveValue("");
  await field.fill(group);
  await field.press("Enter");
  await expect(field).toHaveValue(group);
}

/** The list "Running" (Q29, A 47). */
const runningOf = (page: Page) => page.getByRole("region", { name: "Running", exact: true });

/** The item of the cue stack `name` in the list "Running". */
const itemOf = (page: Page, name: string) => runningOf(page).getByRole("listitem").filter({ has: page.getByText(name, { exact: true }) });

/** The button Stop in the item of the cue stack `name` in the list "Running". */
const stopOf = (page: Page, name: string) => itemOf(page, name).getByRole("button", { name: "Stop", exact: true });

/** RELEASE-PLACE: the place and the size of Release all in the view Running. */
async function releasePlace(page: Page) {
  const view = await boxOf(runningOf(page));
  const { x, y, width, height } = await boxOf(runningOf(page).getByRole("button", { name: "Release all", exact: true }));
  return { x: x - view.x, y: y - view.y, width, height };
}

/** The place of Release all at the first `expectRunning` of each page. */
const releasePlaces = new WeakMap<Page, Awaited<ReturnType<typeof releasePlace>>>();

/**
 * Checks that the list "Running" has one item for each cue stack of `names`, each with the button Stop, and no other item.
 * RELEASE-PLACE: Release all is at the same place as at the first check of the page, with each number of cue stacks in the list. Each Stop is as high as Release all or higher, and no Stop is on the place of Release all.
 */
async function expectRunning(page: Page, names: string[]) {
  await useLayout(page, "Show");
  await expect(runningOf(page).getByRole("listitem")).toHaveCount(names.length);
  for (const name of names) await expect(stopOf(page, name)).toHaveCount(1);
  const place = await releasePlace(page);
  if (!releasePlaces.has(page)) releasePlaces.set(page, place);
  expect(place, `Release all does not move with ${names.length} cue stacks in Running`).toEqual(releasePlaces.get(page));
  const release = await boxOf(runningOf(page).getByRole("button", { name: "Release all", exact: true }));
  for (const name of names) {
    const stop = await boxOf(stopOf(page, name));
    expect(stop.height, `Stop of ${name} is as high as Release all or higher`).toBeGreaterThanOrEqual(release.height);
    const apart = stop.y >= release.y + release.height || stop.y + stop.height <= release.y || stop.x >= release.x + release.width || stop.x + stop.width <= release.x;
    expect(apart, `Stop of ${name} is not on the place of Release all`).toBe(true);
  }
}

/**
 * RELEASE-PLACE: cue stacks run, and the operator makes the window so low that the list in Running does not show all of them. The operator scrolls the list to its end: Release all does not move, and a press reaches it.
 * The window gets its size back at the end. The other checks of the layout are for a window that shows each view, so this step does not read the layout.
 */
async function scrollsUnderRelease(page: Page) {
  await useLayout(page, "Show");
  const { width, height } = page.viewportSize()!;
  // The part of the view that scrolls: the list, or the part of the view that the list is in.
  const scroller = await runningOf(page).getByRole("list").evaluateHandle((list) => {
    let part = list as Element;
    while (!/auto|scroll/.test(getComputedStyle(part).overflowY)) part = part.parentElement!;
    return part;
  });
  // The free room below the items, and half of an item: the window loses the part of its height that takes this from the view.
  const spare = await scroller.evaluate((part) => {
    const items = [...part.querySelectorAll("li")].map((item) => item.getBoundingClientRect());
    return part.getBoundingClientRect().bottom - items[items.length - 1].bottom + items[0].height / 2;
  });
  const view = await boxOf(runningOf(page));
  await page.setViewportSize({ width, height: Math.floor(height - (spare * height) / view.height) });
  const before = await releasePlace(page);
  const scrolled = await scroller.evaluate((part) => {
    part.scrollTop = part.scrollHeight;
    return part.scrollTop;
  });
  expect(scrolled, "the list in Running scrolls when it has more cue stacks than room").toBeGreaterThan(0);
  expect(await releasePlace(page), "Release all does not move when the list scrolls").toEqual(before);
  expect(before, "Release all is at its place in a low window").toEqual(releasePlaces.get(page));
  await runningOf(page).getByRole("button", { name: "Release all", exact: true }).click({ trial: true });
  await page.setViewportSize({ width, height });
}

/**
 * RELEASE-PLACE: two or more cue stacks run in a region of Running with 1 row and 2 columns, so the row does not show all of them. The operator scrolls the row to its end: Release all does not move.
 * Then the operator presses the Stop that is the nearest to the left end of the row two times at the same place, and stops each cue stack that still runs. Release all is at its place after each press, and no press hits it.
 */
async function stopsInStrip(page: Page) {
  const view = runningOf(page);
  const release = view.getByRole("button", { name: "Release all", exact: true });
  const stops = view.getByRole("button", { name: "Stop", exact: true });
  const place = await releasePlace(page);
  const scrolled = await view.getByRole("list").evaluate((list) => {
    let scrolled = 0;
    for (let part: Element | null = list; part && !part.matches("[data-view]"); part = part.parentElement) {
      part.scrollLeft = part.scrollWidth;
      scrolled += part.scrollLeft;
    }
    return scrolled;
  });
  expect(scrolled, "the row of Running scrolls to the side when it has more cue stacks than room").toBeGreaterThan(0);
  expect(await releasePlace(page), "Release all does not move when the row scrolls").toEqual(place);
  /** Whether a press at the centre of each of `buttons` hits it. */
  const reachable = (buttons: Locator) =>
    buttons.evaluateAll((all) =>
      all.map((button) => {
        const { x, y, width, height } = button.getBoundingClientRect();
        return button.contains(document.elementFromPoint(x + width / 2, y + height / 2));
      }),
    );
  expect(await reachable(release), "a press reaches Release all when the row scrolls").toEqual([true]);
  const reached = (await reachable(stops)).indexOf(true);
  expect(reached, "a Stop shows at the end of the row").toBeGreaterThanOrEqual(0);
  const count = await stops.count();
  const at = await boxOf(stops.nth(reached));
  for (let press = 0; press < 2; press += 1) await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
  await afterEngine(() => stops.count(), { message: "the press on Stop takes a cue stack from the row" }).toBeLessThan(count);
  expect(await releasePlace(page), "Release all does not move when a cue stack stops").toEqual(place);
  for (let left = await stops.count(); left > 0; left -= 1) {
    await stops.first().click();
    await expect(stops).toHaveCount(left - 1);
    expect(await releasePlace(page), `Release all does not move with ${left - 1} cue stacks in the row`).toEqual(place);
  }
}

/** The time of the frame of the change: the first frame of `device` after the time `after` that is not the same as the frame at `after`. */
function changeOf(frames: Frame[], device: string, after: number): number {
  const own = frames.filter((frame) => frame.device === device);
  const last = own.filter((frame) => timeOf(frame) <= after).at(-1);
  const changed = own.find((frame) => timeOf(frame) > after && !isDeepStrictEqual(frame.channels, last?.channels));
  if (!changed) throw new Error(`The output did not change after ${after} ms.`);
  return timeOf(changed);
}

/** An engine of the test with its clock and its recording: the first engine, or the engine of the copy of the show file. */
type Run = { engine: string; clock: Clock; recording: Recorder };

/**
 * SOLO-GROUP: Cue stack 3 plays, out of the solo group. Starts Cue stack 1 with its button on Page 2, then moves the fader of Cue stack 2 from 0% to 100% with End.
 * Cue stack 2 starts, and Cue stack 1 of its solo group stops in the same frame: the dimmer of the UV wash goes in a straight line from 255 to 0 in the Fade out of 1 s (M20).
 * From that frame the Mover is at full, and the Ball of Cue stack 3 keeps 255 in each frame. The list Running and the button of Cue stack 1 show the stop at once.
 */
async function soloByFader(page: Page, { engine, clock, recording }: Run, debug: Locator, device: string, check: (checked: Checked) => void) {
  await useLayout(page, "Show");
  const execute = page.getByRole("region", { name: "Execute", exact: true });
  await execute.getByRole("tab", { name: "Page 2", exact: true }).click();
  await toggle(buttonOf(page, "Cue stack 1"), true);
  await execute.getByRole("tab", { name: "Page 1", exact: true }).click();
  await expectRunning(page, ["Cue stack 1", "Cue stack 3"]);
  await expectOutput(engine, debug, { ...HOME, ...UV, ...BALL });
  await clock.advance(await framePeriod(engine));

  const before = await clock.now();
  const fader = faderOf(page, "Cue stack 2");
  await useLayout(page, "Show");
  await expect(fader).toHaveAttribute("aria-valuenow", "0");
  await fader.focus();
  await fader.press("End");
  await expect(fader).toHaveAttribute("aria-valuenow", "100");
  await expectRunning(page, ["Cue stack 2", "Cue stack 3"]);
  await clock.advance(FADE_OUT_MS + (await framePeriod(engine)));
  const end = await clock.now();
  const frames = recording.read();
  const start = changeOf(frames.frames, device, before);
  check(expectFade(frames, { fixture: "UV wash", channel: "Dimmer", from: start, to: start + FADE_OUT_MS, start: 255, end: 0, tolerance: { frames: 0, value: 1 } }));
  check(expectValue(frames, { fixture: "UV wash", channel: "Dimmer", from: start + FADE_OUT_MS, to: end, value: 0 }));
  check(expectNoDroppedFrames(frames, { fixture: "UV wash", channel: "Dimmer", from: before, to: end }));
  for (const channel of ["Spot: Dimmer", "Wash: Dimmer"]) check(expectValue(frames, { fixture: "Mover", channel, from: start, to: end, value: 255 }));
  check(expectValue(frames, { fixture: "Ball", channel: "Master Dimmer", from: before, to: end, value: 255 }));
  await expectOutput(engine, debug, { ...HOME, ...MOVER, ...BALL });
  await useLayout(page, "Show");
  await execute.getByRole("tab", { name: "Page 2", exact: true }).click();
  await expect(buttonOf(page, "Cue stack 1")).toHaveAttribute("aria-pressed", "false");
  await execute.getByRole("tab", { name: "Page 1", exact: true }).click();
  await expectRunning(page, ["Cue stack 2", "Cue stack 3"]);
}

// RUNNING-STOP (Q28, Q29): the list "Running" shows each cue stack that plays now, also a cue stack on a page of Execute that does not show.
// Cue stack 1 (the UV wash at full, Fade out 1 s) plays on Page 2, and Cue stack 2 (the Mover at full, Fade out 0 s) plays on Page 1, which shows.
// The programmer holds the Ball at full. A press on Stop of Cue stack 1 in the list stops it: its dimmer goes in a straight line from 255 to 0 in 1 s (M20),
// and the Mover and the Ball keep 255 in each frame. A press on Stop of Cue stack 2 stops it at once, because its Fade out is 0 s. The Ball keeps 255.
// RELEASE-ALL (Q28, Q29): after that, the operator sets the home value of Green of the Mover to 51, starts Cue stack 2 on Page 1 and Cue stack 1 on Page 2 again,
// and the programmer still holds the Ball at full. A press on Release all stops each cue stack at once, also Cue stack 1 with its Fade out of 1 s, and releases the Ball at once.
// The list Running is empty, the buttons are not pressed, and the output is at the home values in one frame. Then Blackout is on, and Release all keeps it on:
// a cue stack that starts after Release all stays dark until the operator taps Blackout again.
// The decision for a missing decision, in DECISIONS.md:
// (A 47) The desk has the list "Running", as the Playback status window of MagicQ. It has one item for each cue stack that plays, from each page of Execute.
// Each item shows the name of the cue stack and the button "Stop". A press on Stop stops that cue stack with its Fade out, as a press on its button.
// The item goes from the list at once, as the button shows the stop at once (A 40).
// SOLO-GROUP (Q28, Q29): the operator records Cue stack 3 with the Ball at full. In the options, Cue stack 2 (Fade out 0 s) gets the solo group "Front" and a fader,
// and Cue stack 1 (Fade out 1 s, Page 2) gets the solo group "Front". Cue stack 3 stays in no solo group and plays.
// Cue stack 1 plays, and the fader of Cue stack 2 leaves 0%: Cue stack 1 stops with its Fade out of 1 s, and Cue stack 3 keeps on.
// Then a press on the button of Cue stack 1 starts it: Cue stack 2 stops at once, because its Fade out is 0 s, its fader goes to 0%, and Cue stack 3 keeps on.
// The desk opens a copy of the show file: the options show the solo groups, and the fader of Cue stack 2 again stops Cue stack 1 with its Fade out.
// PLAY-ANSWERS: Cue stack 1 is in its Fade out of 1 s when the operator sets its Fade out to 0 s and starts Cue stack 2 with its fader. Cue stack 1 is stopped, so its solo group does not stop it again: it finishes its Fade out.
// The decision for a missing decision, in DECISIONS.md:
// (A 48) The options of a cue stack have the text field "Solo group" after "Fade out". The cue stacks with the same name are in one solo group, also on different pages.
// A new cue stack has an empty field. When a cue stack of a solo group starts with its button or when its fader leaves 0%, each other cue stack of the group stops
// in the same frame with its Fade out, as with Stop in Running. Its button shows the stop at once, and its fader goes to 0%. The show file keeps the solo group.
// RELEASE-PLACE (owner, 2026-12-22; product audit): Release all is in a line at the top of Running, above the list. Each check of the list also checks its place: it is the same with 0, 1 and 2 cue stacks,
// also in a low window in which the list scrolls, and in a region with 1 row that scrolls to the side. Each Stop is as high as Release all. After Stop of Cue stack 2 the list is empty, and a press at the place of that Stop changes no DMX value: the Ball stays at full.
test("the list Running shows each cue stack that plays, also from another page of Execute; Stop in the list stops one cue stack with its Fade out, and the other cue stack and the programmer keep their output; Release all stops each cue stack and releases the programmer at once, and Blackout stays; put two cue stacks in a solo group in their options: when one starts with its button or its fader, the other stops with its Fade out, a cue stack out of the group keeps on, and the show file keeps the solo group", { tag: ["@RUNNING-STOP", "@RELEASE-ALL", "@SOLO-GROUP", "@EXECUTE-LOOK", "@RELEASE-PLACE", "@PLAY-ANSWERS"] }, async ({ page, engine: ENGINE, show, reopen, network, clock, recording, check }, testInfo) => {
  await page.goto(`/?engine=ws://${ENGINE}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");

  // The output of OUT-DDP to a fake DDP device, set before the item, in debug mode. The output is at rest. The mark keeps the patch and the output for the checks.
  const device = await network.plug("Strip");
  expect(await send(ENGINE, { SetOutput: { output: OUTPUT, kind: { Ddp: { address: device.address, color: "Rgbw" } }, universes: { first: 1, count: 1 }, rate: "60" } })).toBe("Accepted");
  const debug = await debugOf(page, device.address);
  await expectOutput(ENGINE, debug, REST);
  await clock.advance(await framePeriod(ENGINE));
  await recording.mark();

  // No cue stack plays: the list Running is empty.
  await expectRunning(page, []);

  // Record Cue stack 1 with the UV wash at full, and set its Fade out to 1 s in its options. It plays.
  await record(page, ENGINE, debug, "UV wash", { ...REST, ...UV }, "Cue stack 1");
  const execute = page.getByRole("region", { name: "Execute", exact: true });
  const optionsButton = execute.getByRole("button", { name: "Cue stack options", exact: true });
  await useLayout(page, "Show");
  await toggle(optionsButton, true);
  await buttonOf(page, "Cue stack 1").click();
  const fadeOut = page.getByRole("region", { name: "Options of Cue stack 1", exact: true }).getByLabel("Fade out", { exact: true });
  await fadeOut.fill(FADE_OUT);
  await fadeOut.press("Enter");
  await expect(fadeOut).toHaveValue(FADE_OUT);
  await toggle(optionsButton, false);
  await expect(buttonOf(page, "Cue stack 1")).toHaveAttribute("aria-pressed", "true");

  // Add Page 2, move Cue stack 1 to its first cell, then show Page 1. Cue stack 1 keeps its output.
  await execute.getByRole("button", { name: "Add page", exact: true }).click();
  await execute.getByRole("tab", { name: "Page 1", exact: true }).click();
  await execute.getByRole("button", { name: "Move", exact: true }).click();
  await buttonOf(page, "Cue stack 1").click();
  await execute.getByRole("tab", { name: "Page 2", exact: true }).click();
  await execute.getByRole("grid").getByRole("gridcell", { name: "Column 1, row 1", exact: true }).click();
  await expect(buttonOf(page, "Cue stack 1")).toHaveAttribute("aria-pressed", "true");
  await execute.getByRole("tab", { name: "Page 1", exact: true }).click();
  await expect(buttonOf(page, "Cue stack 1")).toHaveCount(0);
  await expectOutput(ENGINE, debug, { ...REST, ...UV });

  // Record Cue stack 2 with the Mover at full on Page 1. It plays. Then put the Ball at full in the programmer.
  await record(page, ENGINE, debug, "Mover", { ...REST, ...UV, ...MOVER }, "Cue stack 2");
  await full(page, "Ball");
  await expectOutput(ENGINE, debug, { ...REST, ...UV, ...MOVER, ...BALL });

  // The list Running shows the two cue stacks, also Cue stack 1 on Page 2, which does not show.
  await expectRunning(page, ["Cue stack 1", "Cue stack 2"]);
  await clock.advance(await framePeriod(ENGINE));

  // Press Stop on Cue stack 1 in the list, and advance the Fade out and 1 frame period more. Cue stack 1 goes from the list at once, and Cue stack 2 stays in it.
  const running = await clock.now();
  await stopOf(page, "Cue stack 1").click();
  await expectRunning(page, ["Cue stack 2"]);
  await clock.advance(FADE_OUT_MS + (await framePeriod(ENGINE)));
  const last = await clock.now();
  const stopped = recording.read();
  // The UV wash has no jump channel, so the frame of the stop has the same values as the frames before it: it is the last frame before the first change.
  const changed = changeOf(stopped.frames, device.name, running);
  const stop = timeOf(stopped.frames.filter((frame) => frame.device === device.name && timeOf(frame) < changed).at(-1)!);
  check(expectFade(stopped, { fixture: "UV wash", channel: "Dimmer", from: stop, to: stop + FADE_OUT_MS, start: 255, end: 0, tolerance: { frames: 0, value: 1 } }));
  check(expectValue(stopped, { fixture: "UV wash", channel: "Dimmer", from: stop + FADE_OUT_MS, to: last, value: 0 }));
  check(expectNoDroppedFrames(stopped, { fixture: "UV wash", channel: "Dimmer", from: running, to: last }));
  for (const channel of ["Spot: Dimmer", "Wash: Dimmer"]) check(expectValue(stopped, { fixture: "Mover", channel, from: running, to: last, value: 255 }));
  check(expectValue(stopped, { fixture: "Ball", channel: "Master Dimmer", from: running, to: last, value: 255 }));
  await expectOutput(ENGINE, debug, { ...REST, ...MOVER, ...BALL });
  await expectRunning(page, ["Cue stack 2"]);

  // Press Stop on Cue stack 2 in the list. Its Fade out is 0 s: the Mover goes to rest at once. The list is empty, and the programmer keeps the Ball at full.
  const stopAt = await boxOf(stopOf(page, "Cue stack 2"));
  await stopOf(page, "Cue stack 2").click();
  await expectRunning(page, []);
  await expect(buttonOf(page, "Cue stack 2")).toHaveAttribute("aria-pressed", "false");
  await expectOutput(ENGINE, debug, { ...REST, ...BALL });

  // RELEASE-PLACE: the list is empty now. The operator presses the place of that Stop again: Release all is not there, so the programmer still keeps the Ball at full.
  await useLayout(page, "Show");
  await page.mouse.click(stopAt.x + stopAt.width / 2, stopAt.y + stopAt.height / 2);
  await expectOutput(ENGINE, debug, { ...REST, ...BALL });

  // RELEASE-PLACE: the same in a region with 1 row that is too narrow for 2 cue stacks. Cue stack 2 on Page 1 and Cue stack 1 on Page 2 run again. The operator stops them, and no press hits Release all: the programmer still keeps the Ball at full.
  await useLayout(page, "Show");
  await toggle(buttonOf(page, "Cue stack 2"), true);
  await execute.getByRole("tab", { name: "Page 2", exact: true }).click();
  await toggle(buttonOf(page, "Cue stack 1"), true);
  await execute.getByRole("tab", { name: "Page 1", exact: true }).click();
  await expectOutput(ENGINE, debug, { ...REST, ...UV, ...MOVER, ...BALL });
  await inStrip(page, "Running", { rows: 4, columns: 1 }, () => stopsInStrip(page));
  await clock.advance(FADE_OUT_MS + (await framePeriod(ENGINE)));
  await expectOutput(ENGINE, debug, { ...REST, ...BALL });

  // RELEASE-ALL: in the options of the Mover, set the home value of Green to 51. The output sends 51 at 1/17, and the programmer keeps the Ball at full.
  const patch = page.getByRole("region", { name: "Patch" });
  await useLayout(page, "Patch");
  await patch.getByRole("grid", { name: "Universe 1" }).getByRole("gridcell", { name: "1/1", exact: true }).click();
  await patch.getByRole("button", { name: "Fixture options", exact: true }).click();
  const green = page.getByLabel("Options of Mover", { exact: true }).getByLabel("Home value of Green", { exact: true });
  await green.fill(String(HOME_GREEN));
  await green.press("Enter");
  await expect(green).toHaveValue(String(HOME_GREEN));
  await expectOutput(ENGINE, debug, { ...HOME, ...BALL });
  await clock.advance(await framePeriod(ENGINE));
  await recording.mark();

  // Start Cue stack 2 on Page 1 and Cue stack 1 on Page 2 again. Show Page 1. The list Running shows both, and the output has the cue stacks, the programmer and the home value.
  await useLayout(page, "Show");
  await buttonOf(page, "Cue stack 2").click();
  await expect(buttonOf(page, "Cue stack 2")).toHaveAttribute("aria-pressed", "true");
  await execute.getByRole("tab", { name: "Page 2", exact: true }).click();
  await buttonOf(page, "Cue stack 1").click();
  await expect(buttonOf(page, "Cue stack 1")).toHaveAttribute("aria-pressed", "true");
  await execute.getByRole("tab", { name: "Page 1", exact: true }).click();
  await expectRunning(page, ["Cue stack 1", "Cue stack 2"]);
  await expectOutput(ENGINE, debug, { ...HOME, ...UV, ...MOVER, ...BALL });
  await clock.advance(await framePeriod(ENGINE));

  // Press Release all. Each cue stack stops at once, also Cue stack 1 with its Fade out of 1 s, and the programmer releases the Ball at once. All of it is one frame.
  const releasing = await clock.now();
  const releaseAll = page.getByRole("button", { name: "Release all", exact: true });
  await useLayout(page, "Show");
  await releaseAll.click();
  await expectRunning(page, []);
  await clock.advance(FADE_OUT_MS + (await framePeriod(ENGINE)));
  const end = await clock.now();
  const released = recording.read();
  const jump = changeOf(released.frames, device.name, releasing);
  const before = timeOf(released.frames.filter((frame) => frame.device === device.name && timeOf(frame) < jump).at(-1)!);
  for (const [fixture, channel] of [["UV wash", "Dimmer"], ["Mover", "Spot: Dimmer"], ["Mover", "Wash: Dimmer"], ["Ball", "Master Dimmer"]]) {
    check(expectValue(released, { fixture, channel, from: before, to: before, value: 255 }));
    check(expectValue(released, { fixture, channel, from: jump, to: end, value: 0 }));
  }
  check(expectValue(released, { fixture: "Mover", channel: "Green", from: releasing, to: end, value: HOME_GREEN }));
  check(expectNoDroppedFrames(released, { fixture: "UV wash", channel: "Dimmer", from: releasing, to: end }));
  await expectOutput(ENGINE, debug, HOME);
  await useLayout(page, "Show");
  await expect(buttonOf(page, "Cue stack 2")).toHaveAttribute("aria-pressed", "false");
  await execute.getByRole("tab", { name: "Page 2", exact: true }).click();
  await expect(buttonOf(page, "Cue stack 1")).toHaveAttribute("aria-pressed", "false");
  await execute.getByRole("tab", { name: "Page 1", exact: true }).click();

  // Blackout on, with Cue stack 2 running: the Mover is dark. Release all stops Cue stack 2, and Blackout stays on.
  const blackout = page.getByRole("button", { name: /^Blackout/ });
  await buttonOf(page, "Cue stack 2").click();
  await expectOutput(ENGINE, debug, { ...HOME, ...MOVER });
  await blackout.click();
  await expect(blackout).toHaveAccessibleName("Blackout on");
  await expectOutput(ENGINE, debug, HOME);
  await useLayout(page, "Show");
  await releaseAll.click();
  await expectRunning(page, []);
  await expect(buttonOf(page, "Cue stack 2")).toHaveAttribute("aria-pressed", "false");
  await expect(blackout).toHaveAccessibleName("Blackout on");
  await expectOutput(ENGINE, debug, HOME);

  // Cue stack 2 starts again. Blackout is still on, so the Mover stays dark. A tap on Blackout shows the Mover at full.
  await useLayout(page, "Show");
  await buttonOf(page, "Cue stack 2").click();
  await expectRunning(page, ["Cue stack 2"]);
  await expectOutput(ENGINE, debug, HOME);
  await blackout.click();
  await expect(blackout).toHaveAccessibleName("Blackout");
  await expectOutput(ENGINE, debug, { ...HOME, ...MOVER });

  // SOLO-GROUP: tap the button of Cue stack 2 to stop it. Record Cue stack 3 with the Ball at full on Page 1. It plays.
  await useLayout(page, "Show");
  await toggle(buttonOf(page, "Cue stack 2"), false);
  await expectOutput(ENGINE, debug, HOME);
  await record(page, ENGINE, debug, "Ball", { ...HOME, ...BALL }, "Cue stack 3");
  await expectRunning(page, ["Cue stack 3"]);

  // In the options of Cue stack 2, type the solo group "Front" and set its control to a fader. The fader is at 0%.
  await toggle(optionsButton, true);
  await buttonOf(page, "Cue stack 2").click();
  await typeSoloGroup(page, "Cue stack 2", SOLO_GROUP);
  await optionsOf(page, "Cue stack 2").getByRole("radiogroup", { name: "Playback", exact: true }).getByRole("radio", { name: "Fader", exact: true }).click();
  await expect(faderOf(page, "Cue stack 2")).toHaveAttribute("aria-valuenow", "0");
  await expect(buttonOf(page, "Cue stack 2")).toHaveCount(0);

  // The options of Cue stack 3 show an empty field "Solo group": it is in no solo group. On Page 2, type the solo group "Front" for Cue stack 1.
  // These presses open the options only: Cue stack 3 keeps on, and Cue stack 1 does not start.
  await buttonOf(page, "Cue stack 3").click();
  await expect(soloGroupOf(page, "Cue stack 3")).toHaveValue("");
  await execute.getByRole("tab", { name: "Page 2", exact: true }).click();
  await buttonOf(page, "Cue stack 1").click();
  await typeSoloGroup(page, "Cue stack 1", SOLO_GROUP);
  await toggle(optionsButton, false);
  await expect(buttonOf(page, "Cue stack 1")).toHaveAttribute("aria-pressed", "false");
  await execute.getByRole("tab", { name: "Page 1", exact: true }).click();
  await expect(buttonOf(page, "Cue stack 3")).toHaveAttribute("aria-pressed", "true");
  await expectRunning(page, ["Cue stack 3"]);
  await expectOutput(ENGINE, debug, { ...HOME, ...BALL });

  // Cue stack 1 plays, and the fader of Cue stack 2 leaves 0%: Cue stack 1 stops with its Fade out of 1 s, and Cue stack 3 keeps on.
  await soloByFader(page, { engine: ENGINE, clock, recording }, debug, device.name, check);

  // Press the button of Cue stack 1 on Page 2. Cue stack 1 starts, and Cue stack 2 of its solo group stops in the same frame.
  // The Fade out of Cue stack 2 is 0 s, so the Mover goes from 255 to 0 at once (M20). The Ball of Cue stack 3 keeps 255 in each frame, and the fader of Cue stack 2 goes to 0%.
  await clock.advance(await framePeriod(ENGINE));
  const pressing = await clock.now();
  await useLayout(page, "Show");
  await execute.getByRole("tab", { name: "Page 2", exact: true }).click();
  await toggle(buttonOf(page, "Cue stack 1"), true);
  await expectRunning(page, ["Cue stack 1", "Cue stack 3"]);
  await clock.advance(FADE_OUT_MS / 2);
  const soloEnd = await clock.now();
  const soloed = recording.read();
  const swap = changeOf(soloed.frames, device.name, pressing);
  const held = timeOf(soloed.frames.filter((frame) => frame.device === device.name && timeOf(frame) < swap).at(-1)!);
  for (const channel of ["Spot: Dimmer", "Wash: Dimmer"]) {
    check(expectValue(soloed, { fixture: "Mover", channel, from: held, to: held, value: 255 }));
    check(expectValue(soloed, { fixture: "Mover", channel, from: swap, to: soloEnd, value: 0 }));
  }
  check(expectValue(soloed, { fixture: "UV wash", channel: "Dimmer", from: held, to: held, value: 0 }));
  check(expectValue(soloed, { fixture: "UV wash", channel: "Dimmer", from: swap, to: soloEnd, value: 255 }));
  check(expectValue(soloed, { fixture: "Ball", channel: "Master Dimmer", from: pressing, to: soloEnd, value: 255 }));
  check(expectNoDroppedFrames(soloed, { fixture: "Mover", channel: "Spot: Dimmer", from: pressing, to: soloEnd }));
  await expectOutput(ENGINE, debug, { ...HOME, ...UV, ...BALL });
  await useLayout(page, "Show");
  await execute.getByRole("tab", { name: "Page 1", exact: true }).click();
  await expect(faderOf(page, "Cue stack 2")).toHaveAttribute("aria-valuenow", "0");

  // RELEASE-PLACE: Cue stack 1 and Cue stack 3 run, in a window so low that the list scrolls. Release all stays at its place, and the scroll changes no DMX value.
  await scrollsUnderRelease(page);
  await expectRunning(page, ["Cue stack 1", "Cue stack 3"]);
  await expectOutput(ENGINE, debug, { ...HOME, ...UV, ...BALL });

  // The desk opens a copy of the show file that holds the solo group of Cue stack 1 and of Cue stack 2 in a new engine. No cue stack plays, and the output is at the home values.
  await afterFile(show, () => readFileSync(show, "utf8").split(`"${SOLO_GROUP}"`).length - 1).toBe(2);
  const copy = testInfo.outputPath("reopened.bossylights");
  copyFileSync(show, copy);
  const again = await reopen(copy);
  await page.goto(`/?engine=ws://${again.engine}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  const debugAgain = await debugOf(page, device.address);
  await expectOutput(again.engine, debugAgain, HOME);
  await again.clock.advance(await framePeriod(again.engine));
  await again.recording.mark();
  await expectRunning(page, []);

  // The options show the solo group "Front" for the fader of Cue stack 2 and for Cue stack 1 on Page 2, and an empty field for Cue stack 3.
  await toggle(optionsButton, true);
  await faderOf(page, "Cue stack 2").click();
  await expect(soloGroupOf(page, "Cue stack 2")).toHaveValue(SOLO_GROUP);
  await buttonOf(page, "Cue stack 3").click();
  await expect(soloGroupOf(page, "Cue stack 3")).toHaveValue("");
  await execute.getByRole("tab", { name: "Page 2", exact: true }).click();
  await buttonOf(page, "Cue stack 1").click();
  await expect(soloGroupOf(page, "Cue stack 1")).toHaveValue(SOLO_GROUP);
  await toggle(optionsButton, false);
  await execute.getByRole("tab", { name: "Page 1", exact: true }).click();
  await expectOutput(again.engine, debugAgain, HOME);

  // Cue stack 3 plays. Cue stack 1 plays, and the fader of Cue stack 2 leaves 0%: Cue stack 1 stops with its Fade out of 1 s again, and Cue stack 3 keeps on.
  await useLayout(page, "Show");
  await toggle(buttonOf(page, "Cue stack 3"), true);
  await expectOutput(again.engine, debugAgain, { ...HOME, ...BALL });
  await soloByFader(page, again, debugAgain, device.name, check);

  // PLAY-ANSWERS: Cue stack 1 plays on Page 2, and a press on its button stops it. In the middle of its Fade out of 1 s the operator sets its Fade out to 0 s, and then the fader of Cue stack 2 of its solo group leaves 0%.
  // Cue stack 1 is stopped, so the start of Cue stack 2 does not stop it again: its dimmer finishes the straight line from 255 to 0 in 1 s, and the Ball of Cue stack 3 keeps 255.
  await useLayout(page, "Show");
  await execute.getByRole("tab", { name: "Page 2", exact: true }).click();
  await toggle(buttonOf(page, "Cue stack 1"), true);
  await expectOutput(again.engine, debugAgain, { ...HOME, ...UV, ...BALL });
  await again.clock.advance(await framePeriod(again.engine));
  const fading = await again.clock.now();
  await useLayout(page, "Show");
  await toggle(buttonOf(page, "Cue stack 1"), false);
  await again.clock.advance(FADE_OUT_MS / 2);
  await toggle(optionsButton, true);
  await buttonOf(page, "Cue stack 1").click();
  await expect(fadeOut).toHaveValue(FADE_OUT);
  await fadeOut.fill("0");
  await fadeOut.press("Enter");
  await expect(fadeOut).toHaveValue("0");
  await toggle(optionsButton, false);
  await execute.getByRole("tab", { name: "Page 1", exact: true }).click();
  await expectRunning(page, ["Cue stack 3"]);
  const restarted = await again.clock.now();
  await faderOf(page, "Cue stack 2").focus();
  await faderOf(page, "Cue stack 2").press("End");
  await expectRunning(page, ["Cue stack 2", "Cue stack 3"]);
  await again.clock.advance(FADE_OUT_MS / 2 + (await framePeriod(again.engine)));
  const faded = await again.clock.now();
  const twice = again.recording.read();
  const first = changeOf(twice.frames, device.name, fading);
  const stopping = timeOf(twice.frames.filter((frame) => frame.device === device.name && timeOf(frame) < first).at(-1)!);
  check(expectFade(twice, { fixture: "UV wash", channel: "Dimmer", from: stopping, to: stopping + FADE_OUT_MS, start: 255, end: 0, tolerance: { frames: 0, value: 1 } }));
  check(expectValue(twice, { fixture: "UV wash", channel: "Dimmer", from: stopping + FADE_OUT_MS, to: faded, value: 0 }));
  check(expectNoDroppedFrames(twice, { fixture: "UV wash", channel: "Dimmer", from: fading, to: faded }));
  const solo = changeOf(twice.frames, device.name, restarted);
  for (const channel of ["Spot: Dimmer", "Wash: Dimmer"]) {
    check(expectValue(twice, { fixture: "Mover", channel, from: first, to: restarted, value: 0 }));
    check(expectValue(twice, { fixture: "Mover", channel, from: solo, to: faded, value: 255 }));
  }
  check(expectValue(twice, { fixture: "Ball", channel: "Master Dimmer", from: fading, to: faded, value: 255 }));
  await expectOutput(again.engine, debugAgain, { ...HOME, ...MOVER, ...BALL });
});
