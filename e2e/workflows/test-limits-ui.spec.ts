import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { framePeriod, query, sent } from "../api";
import { expect, test } from "../engine";
import { programmerOf, useLayout } from "../layout";
import { afterEngine } from "../settled";

// TEST-LIMITS-UI (DP10 monitoring, DP9 playback): the browser tests have the 2 limits of `playwright.config.ts`, 5 minutes for a test and 1 minute for an expect, so that a busy computer makes a run slower and does not fail it (owner, 2026-12-22).
// A test that needs more time gets `test.slow()`. No test calls `test.setTimeout`, with a number or with a sum, and a wait has no `timeout` option. A wait for the library of a starting
// engine waits for the event "the library is read" (ENGINE-READY-EVENT): `pictureWhere` of `e2e/api.ts`, in `start` of `e2e/engine.ts`, in `opened()` of `universe-default.spec.ts` and in `libraryRead()` of `shell.spec.ts`.
// A time that the product keeps stays: a fade time. The virtual clock of a test has no time of its own (CLOCK-CHECK-DELTAS):
// `clock.advance` waits for the frames that each output wrote, by their count, and an unplugged device still fails it with the span of the lost frames.
// A press in the UI still gives the same DMX values at the output: the operator finds a DDP device, adds its output and patches a dimmer at full, and waits with no limit of its own.
// The tests that move the engine time, and the other workflow tests, run in the same suite and keep each check that they have.
//
// POLL-TO-EVENT (owner answer c6 of the test timing review, 2026-12-19): no test of e2e/ polls. Each wait is for an event, or a web-first assertion where no event exists, and a value is checked one time
// after its event. The scan below finds each file with a poll. `scripts/check-timing.mjs` refuses a poll in e2e/ too, so `npm run test:checks` fails on a test file with one: the tests after it plant a file
// in a folder of their own and run the check there. The page shows the frame of its picture: `page-frame.spec.ts` checks the event.

const DIMMER = { maker: "Proel", model: "Analogue Dimmer 6Ch", mode: "1Ch Group Mode" };
const ADDRESS = 24;

/** Each source file of a folder, also in its folders. */
const sourcesIn = (folder: string): string[] =>
  readdirSync(folder, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? sourcesIn(join(folder, entry.name)) : entry.name.endsWith(".ts") ? [join(folder, entry.name)] : [],
  );

/** The span of the advance that fails when the device is unplugged. */
const SPAN_MS = 100;

/** The code of a file with no comment: a comment that names a limit is no limit. */
const codeOf = (source: string) =>
  source
    .replace(/^\s*\/\*[\s\S]*?\*\//gm, "")
    .split("\n")
    .map((line) => line.replace(/(^|\s)\/\/.*$/, "$1"))
    .join("\n");

/** A limit of time of a test or of a wait that is not the one of `playwright.config.ts`: a call of a setter on the test, with any argument, or an option of time that is not the limit of the test.
 * The only setter of Playwright on `test` and on its test info is `setTimeout`, the limit of the test. */
const LIMIT = /\b(?:test|testInfo|test\.info\(\))\.set\w*\s*\(|\btimeout\s*:\s*(?!test\.info\(\)\.timeout\b)[^\s,})]+/g;
/** An option of time with the limit of the test: the 2 waits for the library of a starting engine had it until ENGINE-READY-EVENT. */
const LIMIT_OF_TEST = /\btimeout\s*:\s*test\.info\(\)\.timeout\b/g;

/** A limit of time in `playwright.config.ts`: `expect` when this option holds it, its name and its value. */
const CONFIG_LIMIT = /(?:\b(expect)\s*:\s*\{\s*)?\b(\w*timeout)\s*:\s*([^\s,})]+)/gi;

/** A poll: the call of a test that tries a condition again and again, in one line or with its call on the next line, and the retry of a block. */
const POLL = /\bexpect\s*\.\s*poll\b|\.poll\s*\(|\.toPass\s*\(/g;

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
  "the tests of e2e/ have the limits of playwright.config.ts: 5 minutes for a test and 1 minute for an expect, no test sets a limit of its own, no wait has a limit of its own, no wait is a poll, and a press in the UI still gives the same DMX values at the output",
  { tag: ["@TEST-LIMITS-UI", "@CLOCK-CHECK-DELTAS", "@POLL-TO-EVENT"] },
  async ({ page, engine: ENGINE, network, clock }, testInfo) => {
    // Playwright: playwright.config.ts sets the limit of a test and the limit of an expect one time (https://playwright.dev/docs/test-timeouts), and no other limit.
    expect.soft(testInfo.project.timeout, "the limit of a test in playwright.config.ts").toBe(300_000);
    expect.soft(testInfo.timeout, "the limit of this test").toBe(300_000);
    const limits = [...codeOf(readFileSync("playwright.config.ts", "utf8")).matchAll(CONFIG_LIMIT)].map((match) => match.slice(1).filter(Boolean).join(" "));
    expect.soft(limits, "the limits in playwright.config.ts").toEqual(["timeout 300_000", "expect timeout 60_000"]);

    // Each file in e2e/ has no limit of a test with a number and no option of time for a wait.
    const files = sourcesIn("e2e");
    for (const file of files) {
      const found = [...codeOf(readFileSync(file, "utf8")).matchAll(LIMIT)].map((match) => match[0]);
      expect.soft(found, `${file} has a limit of time that no requirement gives`).toEqual([]);
      const ofTest = [...codeOf(readFileSync(file, "utf8")).matchAll(LIMIT_OF_TEST)].map((match) => match[0]);
      expect.soft(ofTest, `${file} has a wait with the limit of the test`).toEqual([]);
      const polls = [...codeOf(readFileSync(file, "utf8")).matchAll(POLL)].length;
      expect.soft(polls, `${file} has ${polls} polls: each wait is for an event or a web-first assertion`).toBe(0);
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

    // A press in the UI: the operator finds a DDP device on the network and adds its output. The desk asks the network again after some seconds, and the limit of an expect is longer.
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
    await afterEngine(async () => {
        const { universes: [[first]], bytes } = await sent(ENGINE, output);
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
    const programmer = programmerOf(page);
    await programmer.getByRole("button", { name: patched[0].name, exact: true }).click();
    const intensity = programmer.getByRole("slider", { name: "Intensity" });
    await intensity.focus();
    await intensity.press("End");
    await expect(intensity).toHaveAttribute("aria-valuenow", "100");

    await useLayout(page, "Outputs");
    await afterEngine(async () => {
        const { universes: [[first]], bytes } = await sent(ENGINE, output);
        return { first, full: bytes.length >= 512, at24: bytes[ADDRESS - 1], at21: bytes[20], lit: bytes.filter((value) => value !== 0).length };
      })
      .toEqual({ first: 1, full: true, at24: 255, at21: 5, lit: 2 });
    await expect(debug.locator("[data-channel]")).toHaveCount(2);
    await expect(debug.locator(`[data-channel="1/${ADDRESS}"]`)).toHaveAttribute("data-value", "255");
    await expect(debug.locator('[data-channel="1/21"]')).toHaveAttribute("data-value", "5");

    // The clock waits for the frames that the output wrote: after an advance the device got more frames than before, and the last one has 255 at 1/24.
    const before = device.frames();
    await clock.advance(await framePeriod(ENGINE));
    expect(device.frames()).toBeGreaterThan(before);
    expect(device.last()?.channels[ADDRESS - 1]).toBe(255);
    expect((await sent(ENGINE, output)).bytes[ADDRESS - 1]).toBe(255);

    // The operator unplugs the device. The advance still fails, with the output, the device, 0 frames of the frames that the engine sent, and the engine time of the span.
    await device.unplug();
    const failed = await clock.advance(SPAN_MS).then(() => undefined, (error: Error) => error.message);
    const span = new RegExp(`^output ${output} \\(${device.name}\\) got 0 of \\d+ frames of the engine time from ([\\d.]+) ms to ([\\d.]+) ms$`).exec(failed ?? "");
    expect(span, failed).not.toBeNull();
    expect(Number(span![2]) - Number(span![1])).toBeCloseTo(100, 6);
  },
);

// `npm run test:checks` refuses a poll in e2e/. The text of each planted file is built from parts, so this file has no poll in its own text.
const EXPECT_POLL = (between: string) => ["expect", "poll"].join(between);
const TO_PASS = ["to", "Pass"].join("");
const PLANTED: Array<{ name: string; source: string; refused: boolean }> = [
  { name: "a poll in one line", source: `await ${EXPECT_POLL(".")}(() => read()).toBe(1);`, refused: true },
  { name: "a poll with its call on the next line", source: `await ${EXPECT_POLL("\n  .")}(() => read())\n  .toBe(1);`, refused: true },
  { name: "a retry of a block", source: `await expect(async () => {\n  expect(await read()).toBe(1);\n}).${TO_PASS}();`, refused: true },
  { name: "a web-first assertion", source: 'await expect(page.getByTestId("status")).toHaveText("connected");', refused: false },
  { name: "a check of a value that the test read", source: "expect(await read()).toBe(1);", refused: false },
];

for (const { name, source, refused } of PLANTED) {
  test(`the check of the tests ${refused ? "refuses" : "accepts"} ${name} in e2e/`, { tag: ["@POLL-TO-EVENT"] }, ({}, testInfo) => {
    // The check reads crates/, e2e/ and shell/ of its working folder. The planted file is the only file of that folder.
    const folder = testInfo.outputPath("planted");
    for (const checked of ["crates", "e2e", "shell"]) mkdirSync(join(folder, checked), { recursive: true });
    writeFileSync(join(folder, "e2e", "planted.spec.ts"), `${source}\n`);
    const run = spawnSync(process.execPath, [resolve("scripts/check-timing.mjs")], { cwd: folder, encoding: "utf8" });
    expect(run.status, run.stderr).toBe(refused ? 1 : 0);
    if (refused) expect(run.stderr, "the message names the planted file").toContain("e2e/planted.spec.ts");
  });
}
