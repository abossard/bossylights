import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { query, sent } from "../api";
import { expect, test } from "../engine";
import { useLayout } from "../layout";

// TEST-LIMITS-UI (DP10 monitoring, DP9 playback): the browser tests have the limits of Playwright, 30 s for a test and 5 s for an expect (owner, 2026-12-19).
// A test that needs more time gets `test.slow()`. No test sets a limit of 0 or a number, and a wait has no `timeout` option. A wait for the library of a starting
// engine waits for the event "the library is read" (ENGINE-READY-EVENT): `pictureWhere` of `e2e/api.ts`, in `start` of `e2e/engine.ts`, in `opened()` of `universe-default.spec.ts` and in `libraryRead()` of `shell.spec.ts`.
// A time that the product keeps stays: a fade time. The virtual clock of a test has no time of its own (CLOCK-CHECK-DELTAS):
// `clock.advance` waits for the frames that each output wrote, by their count, and an unplugged device still fails it with the span of the lost frames.
// A press in the UI still gives the same DMX values at the output: the operator finds a DDP device, adds its output and patches a dimmer at full, and waits with no limit.
// The tests that move the engine time, and the other workflow tests, run in the same suite and keep each check that they have.

const DIMMER = { maker: "Proel", model: "Analogue Dimmer 6Ch", mode: "1Ch Group Mode" };
const ADDRESS = 24;

/** Each source file of a folder, also in its folders. */
const sourcesIn = (folder: string): string[] =>
  readdirSync(folder, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? sourcesIn(join(folder, entry.name)) : entry.name.endsWith(".ts") ? [join(folder, entry.name)] : [],
  );

/** The code of a file with no comment: a comment that names a limit is no limit. */
const codeOf = (source: string) =>
  source
    .replace(/^\s*\/\*[\s\S]*?\*\//gm, "")
    .split("\n")
    .map((line) => line.replace(/(^|\s)\/\/.*$/, "$1"))
    .join("\n");

/** A limit of time of a test or of a wait that is not the default: a limit of a test with a number, also 0, or an option of time that is not the limit of the test. */
const LIMIT = /\b(?:test|testInfo)\.setTimeout\(\s*\d[\d_]*\s*\)|\btimeout\s*:\s*(?!test\.info\(\)\.timeout\b)[^\s,})]+/g;
/** An option of time with the limit of the test: the 2 waits for the library of a starting engine had it until ENGINE-READY-EVENT. */
const LIMIT_OF_TEST = /\btimeout\s*:\s*test\.info\(\)\.timeout\b/g;

/** The names of the shell test that race each wait against a deadline. */
const HANG_NAMES = /\b(?:HANG_MS|TEARDOWN_MS|hangAt|inTime|deadline)\b/;

/** The frame wait of the clock of a test: the part of `e2e/engine.ts` between `virtualClock` and `realClock`. */
const frameWait = (source: string) => source.slice(source.indexOf("function virtualClock("), source.indexOf("const realClock"));

/** What the clock of a test and the tests that use it must not have: a time of their own, a read of the wall clock, and a count that no requirement gives. */
const OF_CLOCK = {
  "a time that a fake device can take to get the frames": /\bARRIVE_MS\b/,
  "a wall clock limit of 60 s": /toBeLessThan\(\s*60_000\s*\)/,
  "a read of the wall clock": /\bDate\s*\.\s*now\b/,
  "a fixed count, or a count of a baseline and a number": /toBeGreaterThan\(\s*(?:[1-9]\d*|\w+\s*\+\s*\d+)\s*\)/,
};
const TIMED = ["e2e/clock.spec.ts", "e2e/frames.spec.ts", "e2e/status.spec.ts", "e2e/workflows/cue-record.spec.ts"];
/** The tests of these files run on the virtual clock: each one moves the engine time with `clock.advance`. */
const VIRTUAL = ["e2e/frames.spec.ts", "e2e/status.spec.ts"];

test(
  "the tests of e2e/ have the limits of Playwright: 30 s for a test and 5 s for an expect, no test sets a limit of 0 or a number, no wait has a limit of its own, and a press in the UI still gives the same DMX values at the output",
  { tag: ["@TEST-LIMITS-UI", "@CLOCK-CHECK-DELTAS"] },
  async ({ page, engine: ENGINE, network, clock }, testInfo) => {
    // Playwright: the limits are its defaults (https://playwright.dev/docs/test-timeouts). playwright.config.ts sets no limit.
    expect.soft(testInfo.project.timeout, "the limit of a test in playwright.config.ts").toBe(30_000);
    expect.soft(testInfo.timeout, "the limit of this test").toBe(30_000);
    expect.soft(codeOf(readFileSync("playwright.config.ts", "utf8")), "playwright.config.ts sets a limit").not.toMatch(/\btimeout\s*:/);

    // Each file in e2e/ has no limit of a test with a number and no option of time for a wait.
    const files = sourcesIn("e2e");
    for (const file of files) {
      const found = [...codeOf(readFileSync(file, "utf8")).matchAll(LIMIT)].map((match) => match[0]);
      expect.soft(found, `${file} has a limit of time that no requirement gives`).toEqual([]);
      const ofTest = [...codeOf(readFileSync(file, "utf8")).matchAll(LIMIT_OF_TEST)].map((match) => match[0]);
      expect.soft(ofTest, `${file} has a wait with the limit of the test`).toEqual([]);
    }
    // The shell test waits for its events with no deadline.
    expect.soft(codeOf(readFileSync("e2e/shell.spec.ts", "utf8")).match(HANG_NAMES)?.[0], "e2e/shell.spec.ts races a wait against a deadline").toBeUndefined();
    // The clock of a test waits for the frames of each output by the count that the output wrote: it has no time of its own, no timer and no deadline clock.
    const engineSource = codeOf(readFileSync("e2e/engine.ts", "utf8"));
    expect.soft(engineSource, "e2e/engine.ts has a time that a fake device can take to get the frames").not.toMatch(OF_CLOCK["a time that a fake device can take to get the frames"]);
    expect.soft(frameWait(engineSource), "e2e/engine.ts has no virtual clock between virtualClock and realClock").toContain("/test/advance");
    expect.soft(frameWait(engineSource), "the virtual clock of e2e/engine.ts waits with a timer").not.toMatch(/\bset(?:Timeout|Interval)\b/);
    expect.soft(frameWait(engineSource), "the virtual clock of e2e/engine.ts waits against a deadline clock").not.toMatch(/\bperformance\b/);
    // The start of an engine waits for the event "the library is read" with the helper `pictureWhere`: no timer, no loop and no query of its own. The helper has no timer.
    const startSource = engineSource.slice(engineSource.indexOf("async function start("), engineSource.indexOf("export const test"));
    expect.soft(startSource, "start of e2e/engine.ts waits for the event with `pictureWhere`").toContain("pictureWhere(");
    expect.soft(startSource, "start of e2e/engine.ts polls").not.toMatch(/\bset(?:Timeout|Interval)\b|\bwhile\b|\bquery\(/);
    expect.soft(codeOf(readFileSync("e2e/api.ts", "utf8")), "the helper `pictureWhere` of e2e/api.ts waits with a timer").not.toMatch(/\bset(?:Timeout|Interval)\b/);
    // The tests of the clock use the virtual clock and deltas: no limit on the wall clock, no read of it and no count that no requirement gives.
    for (const file of TIMED) {
      const source = codeOf(readFileSync(file, "utf8"));
      for (const [what, pattern] of Object.entries(OF_CLOCK)) expect.soft(source, `${file} has ${what}`).not.toMatch(pattern);
    }
    for (const file of VIRTUAL) {
      const source = codeOf(readFileSync(file, "utf8"));
      expect.soft(source, `${file} runs on the real-time clock`).not.toMatch(/clockMode\s*:\s*["']real["']/);
      expect.soft(source, `${file} never moves the engine time`).toMatch(/\bclock\.advance\(/);
    }

    // A press in the UI: the operator finds a DDP device on the network and adds its output. The desk asks the network again after some seconds, so the wait has no limit.
    await page.goto(`/?engine=ws://${ENGINE}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    await useLayout(page, "Outputs");
    const addOutput = page.getByRole("button", { name: "Add output" }).locator("..");
    const device = await network.plug("Strip");
    const found = addOutput.getByRole("radio", { name: `DDP ${device.address}`, exact: true });
    await expect(found).toHaveCount(1);
    await found.click();
    await expect(addOutput.getByLabel("IP address", { exact: true })).toHaveValue(device.address);
    await addOutput.getByLabel("First universe", { exact: true }).fill("1");
    await addOutput.getByRole("button", { name: "Add output" }).click();
    const line = page.getByTestId("outputs").getByRole("listitem").filter({ hasText: `DDP to ${device.address}` });
    await expect(line).toHaveCount(1);
    await line.getByRole("button", { name: "Debug" }).click();
    const debug = line.locator('[data-testid^="debug-"]');
    await expect(debug).toHaveCount(1);
    const output = Number((await debug.getAttribute("data-testid"))?.slice("debug-".length));
    expect(Number.isInteger(output) && output >= 1).toBe(true);

    // The debug mode of the output: the garage rig at rest sends 5 at 1/21 and 0 on each other channel of universe 1.
    await expect
      .poll(async () => {
        const { first, bytes } = await sent(ENGINE, output);
        return { first, full: bytes.length >= 512, at21: bytes[20], lit: bytes.filter((value) => value !== 0).length };
      })
      .toEqual({ first: 1, full: true, at21: 5, lit: 1 });

    // The operator patches one dimmer at 1/24 and sets its intensity to full in the programmer. The output sends 255 at 1/24, and 5 at 1/21 as before.
    await useLayout(page, "Patch");
    const patch = page.getByRole("region", { name: "Patch" });
    await patch.getByLabel("Fixture type", { exact: true }).fill("Analogue Dimmer");
    await patch.getByRole("option", { name: `${DIMMER.maker} ${DIMMER.model}` }).click();
    await patch.getByRole("radio", { name: DIMMER.mode }).click();
    await patch.getByLabel("Universe", { exact: true }).fill("1");
    await patch.getByLabel("Address", { exact: true }).fill(String(ADDRESS));
    await patch.getByRole("button", { name: "Add fixture" }).click();
    await expect(patch.getByRole("listitem").filter({ hasText: DIMMER.model })).toHaveCount(1);
    const patched = (await query(ENGINE)).patch.filter((p) => p.maker === DIMMER.maker && p.model === DIMMER.model);
    expect(patched.map(({ mode, universe, address }) => ({ mode, universe, address }))).toEqual([{ mode: DIMMER.mode, universe: 1, address: ADDRESS }]);

    await useLayout(page, "Programmer");
    const programmer = page.getByRole("region", { name: "Programmer" });
    await programmer.getByRole("button", { name: patched[0].name, exact: true }).click();
    const intensity = programmer.getByRole("slider", { name: "Intensity" });
    await intensity.focus();
    await intensity.press("End");
    await expect(intensity).toHaveAttribute("aria-valuenow", "100");

    await useLayout(page, "Outputs");
    await expect
      .poll(async () => {
        const { first, bytes } = await sent(ENGINE, output);
        return { first, full: bytes.length >= 512, at24: bytes[ADDRESS - 1], at21: bytes[20], lit: bytes.filter((value) => value !== 0).length };
      })
      .toEqual({ first: 1, full: true, at24: 255, at21: 5, lit: 2 });
    await expect(debug.locator("[data-channel]")).toHaveCount(2);
    await expect(debug.locator(`[data-channel="1/${ADDRESS}"]`)).toHaveAttribute("data-value", "255");
    await expect(debug.locator('[data-channel="1/21"]')).toHaveAttribute("data-value", "5");

    // The clock waits for the frames that the output wrote: after an advance the device got more frames than before, and the last one has 255 at 1/24.
    const before = device.frames();
    await clock.advance(100);
    expect(device.frames()).toBeGreaterThan(before);
    expect(device.last()?.channels[ADDRESS - 1]).toBe(255);
    expect((await sent(ENGINE, output)).bytes[ADDRESS - 1]).toBe(255);

    // The operator unplugs the device. The advance still fails, with the output, the device, 0 frames of the frames that the engine sent, and the engine time of the span.
    await device.unplug();
    const failed = await clock.advance(100).then(() => undefined, (error: Error) => error.message);
    const span = new RegExp(`^output ${output} \\(${device.name}\\) got 0 of \\d+ frames of the engine time from ([\\d.]+) ms to ([\\d.]+) ms$`).exec(failed ?? "");
    expect(span, failed).not.toBeNull();
    expect(Number(span![2]) - Number(span![1])).toBeCloseTo(100, 6);
  },
);
