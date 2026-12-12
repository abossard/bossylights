import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { query, sent } from "../api";
import { expect, test } from "../engine";
import { useLayout } from "../layout";

// TEST-LIMITS-UI (DP10 monitoring, DP9 playback): no test and no wait of the browser tests has a time limit that no requirement gives.
// Playwright has no limit for a test and no limit for an expect. A test file has no limit of its own, and a wait has no `timeout` option.
// A time that the product keeps stays: a fade time, the long press, the speed check of the virtual clock and `ARRIVE_MS`, which the check of an unplugged device needs.
// A press in the UI still gives the same DMX values at the output: the operator finds a DDP device, adds its output and patches a dimmer at full, and waits with no limit.
// The tests that move the engine time in parts of 100 ms, and the other workflow tests, run in the same suite and keep each check that they have.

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

/** A limit of time of a test or of a wait: a call that sets the limit of a test or makes it slow, or an option of time, with a value that is not 0. */
const LIMIT = /\b(?:test|testInfo)\.(?:setTimeout\(\s*(?!0\s*\))|slow\()|\btimeout\s*:\s*(?!0\b)[^\s,})]+/g;

/** The names of the shell test that race each wait against a deadline. */
const HANG_NAMES = /\b(?:HANG_MS|TEARDOWN_MS|hangAt|inTime|deadline)\b/;

/** The times that the product keeps, and what each one is for. */
const KEPT = [
  { file: "e2e/engine.ts", pattern: /\bARRIVE_MS\b/, what: "ARRIVE_MS, the time that a fake device can take to get the frames of one part" },
  { file: "e2e/clock.spec.ts", pattern: /toBeLessThan\(\s*60_000\s*\)/, what: "the speed check of the virtual clock" },
  { file: "e2e/workflows/cue-fade.spec.ts", pattern: /\bLONG_PRESS_REAL_MS\b/, what: "the long press of a button" },
  { file: "e2e/workflows/exec-grid.spec.ts", pattern: /\bLONG_PRESS\b/, what: "the long press of a button" },
];

test(
  "no test and no wait of e2e/ has a time limit that no requirement gives: Playwright has no limit for a test and for an expect, and a press in the UI still gives the same DMX values at the output",
  { tag: ["@TEST-LIMITS-UI"] },
  async ({ page, engine: ENGINE, network }, testInfo) => {
    // Playwright: the limit of a test is 0, which is no limit, and the limit of an expect is 0 too.
    expect.soft(testInfo.project.timeout, "the limit of a test in playwright.config.ts").toBe(0);
    expect.soft(testInfo.timeout, "the limit of this test").toBe(0);
    expect.soft(readFileSync("playwright.config.ts", "utf8"), "playwright.config.ts sets the limit of an expect to 0").toMatch(/\bexpect\s*:\s*\{\s*timeout\s*:\s*0\s*,?\s*\}/);

    // Each file in e2e/ has no limit of time for a test and no option of time for a wait. Only a limit of 0 is there.
    const files = sourcesIn("e2e");
    for (const file of files) {
      const found = [...codeOf(readFileSync(file, "utf8")).matchAll(LIMIT)].map((match) => match[0]);
      expect.soft(found, `${file} has a limit of time that no requirement gives`).toEqual([]);
    }
    // The shell test waits for its events with no deadline.
    expect.soft(codeOf(readFileSync("e2e/shell.spec.ts", "utf8")).match(HANG_NAMES)?.[0], "e2e/shell.spec.ts races a wait against a deadline").toBeUndefined();
    // The times that the product keeps stay.
    for (const { file, pattern, what } of KEPT) expect.soft(codeOf(readFileSync(file, "utf8")), `${file} keeps ${what}`).toMatch(pattern);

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
  },
);
