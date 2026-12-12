import { spawn } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { sent } from "../api";
import { expect, test } from "../engine";
import { useLayout } from "../layout";
import { rustFiles, targetArgs, testNames } from "../rust-tests";
import { plugWidget } from "../widget";

// TEST-LIMITS-ENGINE (DP1 output pipeline, DP4 frame mixer): no wait and no poll of the tests in `crates/engine/tests/` and `crates/outputs/tests/` has a time limit that no requirement gives.
// `HANG_GUARD` is gone. No wait has a deadline from the clock of the computer, and no `recv_timeout` or read timeout is a limit. So a slow run waits and does not fail.
// These stay: the short read slice of the DMX USB Pro reader, and the `// poll` sleeps that only pace a loop.
// The test end of the fake DMX USB Pro has no limit for a read: `TTYPort::pair()` gives a read limit of 100 ms, so `common/mod.rs` sets `Duration::MAX`.
// Each test gate lets go when it drops, and it drops before the engine or the device. So a failed test does not lock.
// The tests of both folders run and pass. A press in the UI still gives the same DMX values at the output, on a DMX USB Pro and on a DDP device.

const TREES = ["crates/engine/tests", "crates/outputs/tests"];

/** The folders of the tests, with the name of each file from `crates/`. */
const files = () => TREES.flatMap((tree) => rustFiles(tree)).map((path) => ({ path, name: relative("crates", path), code: codeOf(readFileSync(path, "utf8")) }));

/** The code of a Rust file with no comment: a comment that names a limit is no limit. */
const codeOf = (source: string) =>
  source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .map((line) => line.replace(/(^|\s)\/\/.*$/, "$1"))
    .join("\n");

/**
 * A deadline from the clock of the computer: `HANG_GUARD`, a comparison with the time since a start, the time left until a limit, or a time in the future.
 * A wait of a test lasts until its event.
 */
const DEADLINE =
  /\bHANG_GUARD\b|\.elapsed\(\)\s*[<>]|(?<![=-])[<>]=?\s*[\w:.]*\belapsed\(\)|saturating_sub\([^;]*\belapsed\(\)|\bInstant::now\(\)\s*[+<>]|(?<![=-])[<>]=?\s*(?:std::time::)?Instant::now\(\)/g;
/** A wait of 2 s or more. A time of 1 s is the time of the simulated clock: `health.rs` and `sequence_admission.rs`. */
const LONG_WAIT = /\bDuration::from_secs\(\s*(?:[2-9]|\d{2,})/g;
const TIMEOUT = /\b(?:tokio::time::)?timeout\(/g;
const RECV_TIMEOUT = /\brecv_timeout\(/g;
const SET_TIMEOUT = /\bset_(?:read_|write_)?timeout\(/g;

/** The first argument of each call that `call` finds in `code`, with its spaces made single. */
const firstArgs = (code: string, call: RegExp): string[] =>
  [...code.matchAll(call)].map((found) => {
    const from = (found.index ?? 0) + found[0].length;
    let depth = 0;
    for (let at = from; at < code.length; at++) {
      const c = code[at];
      if ("([{".includes(c)) depth++;
      else if (")]}".includes(c) && depth-- === 0) return code.slice(from, at).trim().replace(/\s+/g, " ");
      else if (c === "," && depth === 0) return code.slice(from, at).trim().replace(/\s+/g, " ");
    }
    return code.slice(from).trim();
  });

/**
 * The read times that stay, with the file of each. The short read slice of the DMX USB Pro reader lets a loop look again.
 * `TTYPort::pair()` gives the test end a read limit of 100 ms, and `TTYPort::set_timeout` has no `None`. So the end of the fake DMX USB Pro sets `Duration::MAX`: no limit.
 * A file that is not here has no read time, or `None`.
 */
const READ_TIMES: Record<string, string[]> = {
  "outputs/tests/dmx_usb_pro.rs": ["Duration::from_millis(5)"],
  "outputs/tests/common/mod.rs": ["Duration::MAX"],
};

/** The body of the function `name`, with its braces. An empty text if the file has no such function. */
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

/** The types in `code` with an `impl Drop` that lets go of something: its `drop` stores a value, sends one, drops one or takes one. */
const guardsIn = (code: string): string[] =>
  [...code.matchAll(/\bimpl(?:<[^>{]*>)?\s+Drop\s+for\s+(\w+)[^{]*\{/g)]
    .filter((found) => /\b(?:store|send|drop|take|swap|fetch_\w+)\(/.test(bodyOf(code.slice(found.index), "drop")))
    .map((found) => found[1]);

/**
 * The tests with a gate: a device that waits in `take`, `terminate` or in a look for the port until the test lets it go.
 * Each test gate lets go when it drops, and it drops before the engine or the device does: the guard is made after `opens`.
 * Variables drop in the reverse order of their making. A test that fails before the line that lets go does not wait for ever in the drop of the engine.
 */
const GATES = [
  { file: "engine/tests/health.rs", test: "a_returned_failure_counts_an_outage_only_in_its_own_generation", opens: /\bDesk::with_open\(/ },
  { file: "engine/tests/health.rs", test: "scorecard_stamps_the_admission_and_the_device_handoff", opens: /\bEngine::start_stepped_measured\(/ },
  { file: "engine/tests/lane.rs", test: "a_new_kind_sends_only_its_newest_frame_once_the_old_device_ended", opens: /\bEngine::start_stepped\(/ },
  { file: "outputs/tests/dmx_usb_pro.rs", test: "a_finish_the_opener_gave_up_on_still_ends_before_the_new_route_is_written", opens: /\bDmxUsbPro::open\(/ },
];

/** Runs `cargo test` in a target folder of its own: the folder of the tests of the engine and of the outputs. */
const cargoTest = (args: string[]) =>
  new Promise<{ code: number | null; out: string; err: string }>((done) => {
    const child = spawn("cargo", ["test", ...args], { env: { ...process.env, CARGO_TARGET_DIR: join(process.cwd(), "target", "test-limits-engine") } });
    const [out, err] = [[] as Buffer[], [] as Buffer[]];
    child.stdout.on("data", (chunk: Buffer) => out.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => err.push(chunk));
    child.on("close", (code) => done({ code, out: Buffer.concat(out).toString(), err: Buffer.concat(err).toString() }));
  });

/** The test targets: each Rust file that is directly in a folder of the tests. A folder in it holds the modules of the targets. */
const targets = () => TREES.flatMap((tree) => readdirSync(tree, { withFileTypes: true }).filter((entry) => entry.isFile() && entry.name.endsWith(".rs")).map((entry) => join(tree, entry.name)));

/** The DMX values that output `output` of `engine` sends on universe 1: the 2 intensities of the Mover, its colour channels and its channel 21, and each channel that is not 0. */
const universe1 = async (engine: string, output: number) => {
  const { first, bytes } = await sent(engine, output);
  const lit = Object.fromEntries(bytes.flatMap((value, at) => (value === 0 ? [] : [[`1/${at + 1}`, value]])));
  return { first, full: bytes.length >= 512, lit };
};

test(
  "no wait and no poll of the tests in crates/engine/tests and crates/outputs/tests has a time limit that no requirement gives: the read slice stays, each gate lets go before the engine, the tests pass, and a press in the UI still gives the same DMX values at a DMX USB Pro and a DDP output",
  { tag: ["@TEST-LIMITS-ENGINE"] },
  async ({ page, engine: ENGINE, adapters, network, frames, clock }) => {
    const sources = files();
    expect(sources.length, `${TREES.join(" and ")} have Rust files`).toBeGreaterThan(0);

    for (const { name, code } of sources) {
      // No `HANG_GUARD`, and no deadline from the clock of the computer.
      expect.soft([...code.matchAll(DEADLINE)].map((found) => found[0]), `${name} has a deadline that no requirement gives`).toEqual([]);
      // No wait of 2 s or more: the waits of 2 s, 10 s and 60 s are gone.
      expect.soft([...code.matchAll(LONG_WAIT)].map((found) => found[0]), `${name} has a wait of 2 s or more`).toEqual([]);
      // No `timeout` and no `recv_timeout`: the tests of these folders have no window that checks that something does not come.
      expect.soft(firstArgs(code, TIMEOUT), `${name} has a timeout`).toEqual([]);
      expect.soft(firstArgs(code, RECV_TIMEOUT), `${name} has a recv_timeout`).toEqual([]);
      // The read times that stay are the short read slice and the end of the fake DMX USB Pro with no limit. Another read time is `None`.
      expect.soft(firstArgs(code, SET_TIMEOUT).filter((argument) => argument !== "None" || name in READ_TIMES), `${name} has a read time`).toEqual(READ_TIMES[name] ?? []);
    }
    const codeIn = (name: string) => sources.find((file) => file.name === name)?.code ?? "";
    // `HANG_GUARD` is not a name that the files give any more.
    expect.soft(codeIn("outputs/tests/common/mod.rs"), "common/mod.rs has no HANG_GUARD").not.toContain("HANG_GUARD");

    // Each test gate lets go when it drops, and it drops before the engine: its guard is made after the engine starts.
    const guards = sources.flatMap(({ code }) => guardsIn(code));
    for (const { file, test: name, opens } of GATES) {
      const body = bodyOf(codeIn(file), name);
      expect.soft(body, `${file} has the test ${name}`).not.toBe("");
      const started = body.search(opens);
      expect.soft(started, `${file} ${name} starts the engine or the device`).toBeGreaterThanOrEqual(0);
      const made = guards.map((guard) => body.slice(Math.max(started, 0)).search(new RegExp(`\\b${guard}\\b`))).filter((at) => at >= 0);
      expect.soft(made.length, `${file} ${name} makes a guard after the engine starts, and the drop of the guard lets the gate go (types with a Drop: ${guards.join(", ") || "none"})`).toBeGreaterThan(0);
    }

    // The tests of both folders run and pass, one target after the other: each test function of each file, with no warning from the build.
    for (const path of targets()) {
      const args = targetArgs(path) ?? [];
      const run = await cargoTest(args);
      for (const name of testNames(readFileSync(path, "utf8"))) expect.soft(run.out, `the test ${name} of ${args.join(" ")}`).toMatch(new RegExp(`^test (?:\\S*::)?${name} \\.\\.\\. ok$`, "m"));
      expect.soft(run.out, `the result of ${args.join(" ")}`).toMatch(/^test result: ok\. [1-9]\d* passed; 0 failed;/m);
      expect.soft(run.err.match(/^warning:.*$/gm) ?? [], `the build of ${args.join(" ")} has a warning`).toEqual([]);
      expect.soft(run.code, `${run.out.slice(-3000)}\n${run.err.slice(-1500)}`).toBe(0);
    }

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
      for (const { what, output } of outputs) await expect.poll(() => universe1(ENGINE, output), { message: what }).toEqual({ first: 1, full: true, lit: { "1/21": 5 } });

      // DP4 frame mixer: the operator selects the Mover, sets its intensity to full and its Red to full, and presses Record. This is Cue stack 1.
      await useLayout(page, "Programmer");
      const programmer = page.getByRole("region", { name: "Programmer" });
      const mover = programmer.getByRole("group", { name: "Fixtures", exact: true }).getByRole("button", { name: "Mover", exact: true });
      const intensity = programmer.getByRole("slider", { name: "Intensity", exact: true });
      const red = programmer.getByRole("slider", { name: "Red", exact: true });
      const blue = programmer.getByRole("slider", { name: "Blue", exact: true });
      await mover.click();
      await expect(mover).toHaveAttribute("aria-pressed", "true");
      await intensity.focus();
      await intensity.press("End");
      await expect(intensity).toHaveAttribute("aria-valuenow", "100");
      await red.focus();
      await red.press("End");
      await expect(red).toHaveAttribute("aria-valuenow", "100");
      await programmer.getByRole("button", { name: "Record", exact: true }).click();

      // Then the Mover at half intensity and full Blue. This is Cue stack 2.
      await mover.click();
      await intensity.focus();
      await intensity.press("End");
      for (let step = 0; step < 5; step++) await intensity.press("PageDown");
      await expect(intensity).toHaveAttribute("aria-valuenow", "50");
      await blue.focus();
      await blue.press("End");
      await expect(blue).toHaveAttribute("aria-valuenow", "100");
      await programmer.getByRole("button", { name: "Record", exact: true }).click();

      // Both cue stacks run: Running lists them, as the HTP intensity of Cue stack 1 and the LTP colour of Cue stack 2 reach each output.
      await clock.advance(100);
      await useLayout(page, "Show");
      const running = page.getByRole("region", { name: "Running" });
      await expect(running).toContainText("Cue stack 1");
      await expect(running).toContainText("Cue stack 2");
      await useLayout(page, "Outputs");
      const MIXED = { "1/6": 255, "1/8": 72, "1/14": 255, "1/18": 255, "1/21": 5 };
      for (const { what, output, debug } of outputs) {
        await expect.poll(() => universe1(ENGINE, output), { message: what }).toEqual({ first: 1, full: true, lit: MIXED });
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
