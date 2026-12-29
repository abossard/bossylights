import { readFileSync } from "node:fs";
import { framePeriod, sent } from "../api";
import { expect, test } from "../engine";
import { programmerOf, showFader, useLayout } from "../layout";
import { plugWidget } from "../widget";
import { afterEngine } from "../settled";

// TEST-LIMITS-ENGINE (DP1 output pipeline, DP4 frame mixer): no wait and no poll of the tests in `crates/engine/tests/` and `crates/outputs/tests/` has a time limit that no requirement gives.
// ENGINE-TESTS-DELTAS (FR1, DP1 output pipeline, DP4 frame mixer): no test of the 2 folders sleeps, and each test reads a frame as a delta from the frame that it starts at.
// A test measures a room until the engine refuses, and assumes no count that its setup took.
// The checks of these Rust files are Rust tests in the module `crates/outputs/tests/test_waits/mod.rs`. Each test target of the 2 folders has it, so the gate runs them
// when a file of the folders changes. They keep the short read slice of the DMX USB Pro reader,
// the end of the fake DMX USB Pro with no read limit, and the order of each test gate: it lets go when it drops, and it drops before the engine or the device.
// Each test target of the 2 folders has `#![deny(warnings)]`, so a warning fails its build in the gate.
// `Wakes::until` in `crates/engine/src/wake.rs` is a product file, so this spec reads it: the wait of a test for the stepped tick lasts until its event.
// This test keeps the UI part: a press in the UI still gives the same DMX values at the output, on a DMX USB Pro and on a DDP device.

const WAKE = "crates/engine/src/wake.rs";

/** The code of a Rust source with no comment: a comment that names a limit is no limit. */
const codeOf = (source: string) =>
  source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .map((line) => line.replace(/(^|\s)\/\/.*$/, "$1"))
    .join("\n");

/** The body of the first function `name` in `code`, with its braces. An empty text if the code has no such function. */
const bodyOf = (code: string, name: string) => {
  const at = code.search(new RegExp(`\\bfn\\s+${name}\\s*[(<]`));
  const open = at < 0 ? -1 : code.indexOf("{", at);
  if (open < 0) return "";
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    if (code[i] === "{") depth++;
    else if (code[i] === "}" && --depth === 0) return code.slice(open, i + 1);
  }
  return code.slice(open);
};

/** The DMX values that output `output` of `engine` sends on universe 1: the 2 intensities of the Mover, its colour channels and its channel 21, and each channel that is not 0. */
const universe1 = async (engine: string, output: number) => {
  const { universes: [[first]], bytes } = await sent(engine, output);
  const lit = Object.fromEntries(bytes.flatMap((value, at) => (value === 0 ? [] : [[`1/${at + 1}`, value]])));
  return { first, full: bytes.length >= 512, lit };
};

test(
  "a press in the UI gives the same DMX values at a DMX USB Pro and a DDP output as before: the operator adds both outputs, records the Mover at full Red and at half intensity with full Blue, and both outputs send the HTP intensity and the LTP colour",
  { tag: ["@TEST-LIMITS-ENGINE", "@ENGINE-TESTS-DELTAS"] },
  async ({ page, engine: ENGINE, adapters, network, frames, clock }) => {
    // DP1 output pipeline: a DMX USB Pro and a DDP device are on the network. The operator adds an output for each on universe 1 and turns on its debug mode.
    await page.goto(`/?engine=ws://${ENGINE}/api`);
    await expect(page.getByTestId("status")).toHaveText("connected");
    const widget = await plugWidget(adapters, "EN000001");
    const device = await network.plug("Strip");
    try {
      await useLayout(page, "Outputs");
      const addOutput = page.getByRole("button", { name: "Add output" }).locator("..");
      await addOutput.getByRole("radio", { name: "DMX USB Pro", exact: true }).click();
      await addOutput.getByLabel("First universe", { exact: true }).fill("1");
      await addOutput.getByRole("button", { name: "Add output" }).click();
      const usbLine = page.getByTestId("outputs").getByRole("listitem").filter({ hasText: "DMX USB Pro" });
      await expect(usbLine).toHaveCount(1);
      await usbLine.getByRole("button", { name: "Debug" }).click();
      const usbDebug = usbLine.locator('[data-testid^="debug-"]');
      await expect(usbDebug).toHaveCount(1);
      const usbOutput = Number((await usbDebug.getAttribute("data-testid"))?.slice("debug-".length));

      const found = addOutput.getByRole("radio", { name: `DDP ${device.address}`, exact: true });
      await expect(found).toHaveCount(1);
      await found.click();
      await expect(addOutput.getByLabel("IP address", { exact: true })).toHaveValue(device.address);
      await addOutput.getByLabel("First universe", { exact: true }).fill("1");
      await addOutput.getByRole("button", { name: "Add output" }).click();
      const ddpLine = page.getByTestId("outputs").getByRole("listitem").filter({ hasText: `DDP to ${device.address}` });
      await expect(ddpLine).toHaveCount(1);
      await ddpLine.getByRole("button", { name: "Debug" }).click();
      const ddpDebug = ddpLine.locator('[data-testid^="debug-"]');
      await expect(ddpDebug).toHaveCount(1);
      const ddpOutput = Number((await ddpDebug.getAttribute("data-testid"))?.slice("debug-".length));
      expect([usbOutput, ddpOutput].every((output) => Number.isInteger(output) && output >= 1) && usbOutput !== ddpOutput).toBe(true);
      const outputs = [
        { what: "DMX USB Pro", output: usbOutput, debug: usbDebug },
        { what: "DDP", output: ddpOutput, debug: ddpDebug },
      ];

      // The garage rig at rest: 5 at 1/21 and 0 on each other channel of universe 1, on both outputs.
      for (const { what, output } of outputs) await afterEngine(() => universe1(ENGINE, output), { message: what }).toEqual({ first: 1, full: true, lit: { "1/21": 5 } });

      // DP4 frame mixer: the operator selects the Mover, sets its intensity to full and its Red to full, and presses Record. This is Cue stack 1.
      await useLayout(page, "Programmer");
      const programmer = programmerOf(page);
      const mover = programmer.getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: "Mover", exact: true });
      const intensity = programmer.getByRole("slider", { name: "Intensity", exact: true });
      const red = programmer.getByRole("slider", { name: "Red", exact: true });
      const blue = programmer.getByRole("slider", { name: "Blue", exact: true });
      await mover.click();
      await expect(mover).toHaveAttribute("aria-pressed", "true");
      await showFader(page, "Intensity");
      await intensity.focus();
      await intensity.press("End");
      await expect(intensity).toHaveAttribute("aria-valuenow", "100");
      await showFader(page, "Red");
      await red.focus();
      await red.press("End");
      await expect(red).toHaveAttribute("aria-valuenow", "100");
      await programmer.getByRole("button", { name: "Record", exact: true }).click();

      // Then the Mover at half intensity and full Blue. This is Cue stack 2.
      await expect(mover).toHaveAttribute("aria-pressed", "false");
      await mover.click();
      await expect(mover).toHaveAttribute("aria-pressed", "true");
      await showFader(page, "Intensity");
      await intensity.focus();
      await intensity.press("End");
      for (let step = 0; step < 5; step++) await intensity.press("PageDown");
      await expect(intensity).toHaveAttribute("aria-valuenow", "50");
      await showFader(page, "Blue");
      await blue.focus();
      await blue.press("End");
      await expect(blue).toHaveAttribute("aria-valuenow", "100");
      await programmer.getByRole("button", { name: "Record", exact: true }).click();

      // Both cue stacks run: Running lists them, as the HTP intensity of Cue stack 1 and the LTP colour of Cue stack 2 reach each output.
      await clock.advance(await framePeriod(ENGINE));
      await useLayout(page, "Show");
      const running = page.getByRole("region", { name: "Running" });
      await expect(running).toContainText("Cue stack 1");
      await expect(running).toContainText("Cue stack 2");
      await useLayout(page, "Outputs");
      const MIXED = { "1/6": 255, "1/8": 72, "1/14": 255, "1/18": 255, "1/21": 5 };
      for (const { what, output, debug } of outputs) {
        await afterEngine(() => universe1(ENGINE, output), { message: what }).toEqual({ first: 1, full: true, lit: MIXED });
        for (const [channel, value] of Object.entries(MIXED)) await expect(debug.locator(`[data-channel="${channel}"]`), `${what} ${channel}`).toHaveAttribute("data-value", String(value));
        // The debug mode lists only the channels that are not 0: Red at 1/16 went back to 0.
        await expect(debug.locator("[data-channel]"), `${what} channels in debug mode`).toHaveCount(Object.keys(MIXED).length);
        await expect(debug.locator('[data-channel="1/16"]'), `${what} 1/16`).toHaveCount(0);
      }
      // The fake devices got the same values on the wire: the last frame of the widget and of the DDP device.
      const wire = (name: string) => frames().filter((frame) => frame.device === name).at(-1)?.channels;
      const MIXED_CHANNELS = Object.entries(MIXED).map(([channel, value]) => [Number(channel.slice(2)) - 1, value] as const);
      for (const name of [widget.name, device.name]) {
        const last = wire(name);
        expect(last?.length, `${name} got a frame`).toBeGreaterThanOrEqual(512);
        expect(
          last?.flatMap((value, at) => (value === 0 ? [] : [[at, value]])),
          `the last frame at ${name}`,
        ).toEqual(MIXED_CHANNELS);
      }
    } finally {
      await widget.unplug();
    }
  },
);

test(
  "`Wakes::until` waits for the stepped tick until its event: it has no time limit of 10 s, and the drop of `Wakes` still lets the tick run before the engine drops",
  { tag: ["@ENGINE-TESTS-DELTAS"] },
  () => {
    const code = codeOf(readFileSync(WAKE, "utf8"));
    const until = bodyOf(code, "until");
    expect(until, `${WAKE} has Wakes::until`).not.toBe("");
    // A slow run waits and does not fail: no wait of a test for the tick or the outputs gives up after a time.
    expect.soft(code.match(/\bGIVE_UP\b/)?.[0], `${WAKE} gives a time limit to the waits of a test`).toBeUndefined();
    expect.soft(until.match(/\belapsed\(\)|\bTimedOut\b/)?.[0], "Wakes::until compares the time since its start with a limit").toBeUndefined();
    expect.soft(until, "Wakes::until looks again until `done` holds").toMatch(/\bwhile\s+!\s*done\(/);
    // The order of the gate before the engine: `Wakes` drops before the engine, and its drop lets the tick wake on its own.
    // So a test that fails while it holds the tick does not wait for ever in the drop of the engine.
    const drop = code.search(/\bimpl\s+Drop\s+for\s+Wakes\b/);
    expect(drop, `${WAKE} has a Drop for Wakes`).toBeGreaterThanOrEqual(0);
    expect(bodyOf(code.slice(drop), "drop"), "the drop of Wakes lets the tick run").toMatch(/\bself\.run\(\)/);
  },
);
