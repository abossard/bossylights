import { copyFileSync, readFileSync } from "node:fs";
import { framePeriod, sent } from "../api";
import { expect, test } from "../engine";
import { useLayout } from "../layout";
import { afterEngine, afterFile } from "../settled";

// TEST-LIMITS-SERVER (DP1 output pipeline, DP4.4 queue budget, DP11 show file): no wait and no poll of the engine tests in `crates/engine-server/tests/` has a time limit that no requirement gives.
// SERVER-TESTS-VIRTUAL (FR1, DP1 output pipeline, DP4.4 queue budget, DP11 show file): the engine tests of the files that the item names run in virtual time and wait for the frame or the answer that they check.
// The checks of these Rust files are Rust tests in the module `crates/engine-server/tests/test_waits/mod.rs`. Each test target of the crate has it, so the gate runs them
// with the engine tests that they scan.
// This test keeps the UI part: a press in the UI still gives the same DMX values at the output, also from the show file.
// The files of `crates/outputs/tests/common/` are in the item TEST-LIMITS-ENGINE.

test(
  "a press in the UI gives the same DMX values at the output as before, also from the show file: the operator adds a DDP output, records the Mover at full, opens the show file again and presses Cue stack 1",
  { tag: ["@TEST-LIMITS-SERVER", "@SERVER-TESTS-VIRTUAL", "@ONE-PATH-USERS"] },
  async ({ page, engine: ENGINE, network, show, clock, reopen }, testInfo) => {
    // DP1 output pipeline: the operator finds a DDP device on the network, adds its output on universe 1 and turns on its debug mode.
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

    /** The DMX values that output `output` of `engine` sends on universe 1: the 2 intensities of the Mover, its channel 21 and the count of channels that are not 0. */
    const universe1 = async (engine: string) => {
      const { first, bytes } = await sent(engine, output);
      return { first, full: bytes.length >= 512, at6: bytes[5], at14: bytes[13], at21: bytes[20], lit: bytes.filter((value) => value !== 0).length };
    };
    const REST = { first: 1, full: true, at6: 0, at14: 0, at21: 5, lit: 1 };
    const FULL = { first: 1, full: true, at6: 255, at14: 255, at21: 5, lit: 3 };
    // The garage rig at rest: 5 at 1/21 and 0 on each other channel of universe 1.
    await afterEngine(() => universe1(ENGINE)).toEqual(REST);

    // DP4.4 queue budget: the operator selects the Mover, sets its intensity to full and presses Record. The output sends 255 at 1/6 and 1/14, and 5 at 1/21 as before.
    await useLayout(page, "Programmer");
    const programmer = page.getByRole("region", { name: "Programmer" });
    const mover = programmer.getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: "Mover", exact: true });
    await mover.click();
    await expect(mover).toHaveAttribute("aria-pressed", "true");
    const intensity = programmer.getByRole("slider", { name: "Intensity", exact: true });
    await intensity.focus();
    await intensity.press("End");
    await expect(intensity).toHaveAttribute("aria-valuenow", "100");
    await programmer.getByRole("button", { name: "Record", exact: true }).click();
    await clock.advance(await framePeriod(ENGINE));
    await useLayout(page, "Outputs");
    await afterEngine(() => universe1(ENGINE)).toEqual(FULL);
    await expect(debug.locator('[data-channel="1/6"]')).toHaveAttribute("data-value", "255");
    await expect(debug.locator('[data-channel="1/14"]')).toHaveAttribute("data-value", "255");
    await expect(debug.locator('[data-channel="1/21"]')).toHaveAttribute("data-value", "5");

    // DP11 show file: the show file holds Cue stack 1. The desk opens a copy of it in a new engine, and the output is at rest.
    await afterFile(show, () => readFileSync(show, "utf8").includes('"Cue stack 1"')).toBe(true);
    const copy = testInfo.outputPath("reopened.bossylights");
    copyFileSync(show, copy);
    const again = await reopen(copy);
    await page.goto(`/?engine=ws://${again.engine}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    await useLayout(page, "Outputs");
    const lineAgain = page.getByTestId("outputs").getByRole("listitem").filter({ hasText: `DDP to ${device.address}` });
    await expect(lineAgain).toHaveCount(1);
    await lineAgain.getByRole("button", { name: "Debug" }).click();
    const debugAgain = lineAgain.locator(`[data-testid="debug-${output}"]`);
    await expect(debugAgain).toHaveCount(1);
    await again.clock.advance(await framePeriod(again.engine));
    await afterEngine(() => universe1(again.engine)).toEqual(REST);

    // A press on the button of Cue stack 1 in Execute starts it: Running shows it, and the output sends 255 at 1/6 and 1/14, and 5 at 1/21.
    await useLayout(page, "Show");
    const button = page.getByRole("region", { name: "Execute" }).getByRole("button", { name: "Cue stack 1", exact: true });
    await expect(button).toHaveCount(1);
    await button.click();
    await expect(page.getByRole("region", { name: "Running" })).toContainText("Cue stack 1");
    await again.clock.advance(await framePeriod(again.engine));
    await afterEngine(() => universe1(again.engine)).toEqual(FULL);
    await useLayout(page, "Outputs");
    await expect(debugAgain.locator('[data-channel="1/6"]')).toHaveAttribute("data-value", "255");
    await expect(debugAgain.locator('[data-channel="1/14"]')).toHaveAttribute("data-value", "255");
    await expect(debugAgain.locator('[data-channel="1/21"]')).toHaveAttribute("data-value", "5");
  },
);
