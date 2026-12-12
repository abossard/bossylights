import { spawn } from "node:child_process";
import { copyFileSync, readFileSync } from "node:fs";
import { basename, join, relative } from "node:path";
import { sent } from "../api";
import { expect, test } from "../engine";
import { useLayout } from "../layout";
import { rustFiles, targetArgs, testNames } from "../rust-tests";

// TEST-LIMITS-SERVER (DP1 output pipeline, DP4.4 queue budget, DP11 show file): no wait and no poll of the engine tests in `crates/engine-server/tests/` has a time limit that no requirement gives.
// `HANG_GUARD` is gone. No wait has a deadline from the clock of the computer, and no `timeout`, `recv_timeout` or read timeout is a limit. So a slow run waits and does not fail.
// SERVER-TESTS-VIRTUAL (FR1, DP1 output pipeline, DP4.4 queue budget, DP11 show file): a test in the files that the item names has no sleep and no `recv_timeout`.
// Its engine runs in virtual time (`Engine::start_stepped`, or `--clock virtual` for the engine process), and it waits for the frame or the answer that it checks.
// So the windows of 1 s, 2 s and `recv_timeout` that checked that nothing comes are gone: the test moves the engine time and compares the values with the values before.
// `show_outputs.rs` reads no fixed count of frames, and `hardware_checks.rs` gives `dmx-out` no fixed count of seconds.
// What stays: the short read slices of the listener loops of the PTY, which only let a loop look again.
// The hardware checks of `scripts/hardware-run.mjs` get `--wait 0`: 0 is no limit, as `timeout: 0` in Playwright (A 74). The hardware checks that the test runs prove it.
// The engine tests of the files that the item names run and pass. A press in the UI still gives the same DMX values at the output, also from the show file.
// The files of `crates/outputs/tests/common/` are in the item TEST-LIMITS-ENGINE.

const TESTS = "crates/engine-server/tests";

/** The files that the item SERVER-TESTS-VIRTUAL names, as paths in `TESTS`. `patch/` holds the modules of `patch.rs`. */
const NAMED = [
  /^show\.rs$/,
  /^patch(?:\.rs|\/)/,
  /^linked_sequences\.rs$/,
  /^routes\/cutover\.rs$/,
  /^scenarios\/(?:reroute|wire)\//,
  /^scenarios\/performance\/whole_performance\.rs$/,
];
/** A call of the wait for a time of the computer. The class keeps the word out of this line. */
const WAIT_ON_THE_CLOCK = /\bsl[e]ep\s*\(/g;
/** An engine that runs in real time. `start_stepped` and `start_virtual` run in virtual time. */
const REAL_TIME_ENGINE = /\bEngine::start(?:_with|_measured)?\s*\(/g;
/** A test that starts the engine process, and the flags that give it virtual time. */
const ENGINE_PROCESS = /\bCARGO_BIN_EXE_bossylights-engine\b/;
const VIRTUAL_PROCESS = /"--clock"\W+"virtual"|"--clock=virtual"/;
/** A loop with a count of passes that is a number, for example the 3 frames of `show_outputs.rs`: a check of a delta has none. */
const COUNTED_LOOP = /\bfor\s+\w+\s+in\s+\d+\s*\.\.=?\s*\d+\b/g;
/** A `dmx-out` check that runs for a number of seconds, and the count that ends with the same number. */
const SECONDS_OF_THE_CLOCK = /"--seconds"\s*,\s*"[1-9]\d*"|\bfailed in [1-9]\d* s"/g;
/** The short read slices of the PTY listener loops that stay: the file, the call and its first argument. */
const SLICES = [
  { file: "common/mod.rs", call: "set_timeout", slices: ["Duration::from_millis(20)", "Duration::from_millis(20)"] },
  { file: "scenarios/wire/dmx_usb_pro.rs", call: "set_timeout", slices: ["Duration::from_millis(10)"] },
];
/** The longest read slice: a time that only lets a loop look again. */
const SLICE_MS = 100;

/**
 * A deadline from the clock of the computer: `HANG_GUARD`, a comparison with the time since a start, the time left until a limit, or a time in the future.
 * `virtual_clock.rs` divides the time since its start by the frames, and that is no limit.
 */
const DEADLINE =
  /\bHANG_GUARD\b|\.elapsed\(\)\s*[<>]|(?<![=-])[<>]=?\s*[\w:.]*\belapsed\(\)|saturating_sub\([^;]*\belapsed\(\)|\bInstant::now\(\)\s*[+<>]|(?<![=-])[<>]=?\s*(?:std::time::)?Instant::now\(\)/g;

/** The test functions of Rust files in `TESTS`. */
const testsIn = (...names: string[]) => names.flatMap((name) => testNames(readFileSync(join(TESTS, name), "utf8")));

/** The scenario modules of `scenarios.rs`: one for each file in `scenarios/`, named as the file. */
const SCENARIOS = rustFiles(join(TESTS, "scenarios")).map((path) => `${basename(path, ".rs")}::`);

/**
 * The engine tests that run, in the target of each file, with the filters of `cargo test`. A filter that ends in `::` is a module. No filter runs each test of the target.
 * `also` names tests that the run of a whole target must show as passed.
 * They are the tests of each file that the item SERVER-TESTS-VIRTUAL names, at each window, each read slice, each gate before the engine and each kind of limit.
 */
const RUNS: { file: string; filters: string[]; also?: string[] }[] = [
  // DP1 output pipeline: each test of routes/cutover.rs, the gates before the engine and in the devices, and the read limit of the DDP socket in publication.rs and recovery.rs.
  {
    file: "routes.rs",
    filters: [
      ...testsIn("routes/cutover.rs"),
      "a_press_already_due_on_the_old_run_reaches_the_wire_before_reroute_acceptance",
      "a_resize_that_will_be_refused_keeps_sending_the_old_run_while_it_opens",
      "an_accepted_reroute_sends_only_the_newest_queued_old_frame_first",
      "shifting_one_universe_restarts_the_lane_and_keeps_the_device",
      "a_lost_device_reopens_the_old_run_after_a_refused_resize",
      "a_refused_reroute_keeps_the_old_run_sending_during_open",
    ],
  },
  // DP1: each scenario of `scenarios/reroute/`, `scenarios/wire/` and `scenarios/performance/`: the reroutes, the drain that a second client sees, a stop during the switches,
  // the DMX USB Pro with its read slice, the hardware checks with `--wait 0`, the shown outputs, the whole performance, and the gate for an early Health.
  {
    file: "scenarios.rs",
    filters: [...SCENARIOS, "a_query_keeps_pending_events_and_health_waits_500_ms_of_engine_time"],
  },
  // DP4.4 queue budget: each admission test, a press behind a pending open (the wait of 5 s in api.rs), the gate of a Health, and a stop that ends the wait for a half request.
  { file: "admit.rs", filters: [] },
  {
    file: "api.rs",
    filters: ["a_press_behind_a_pending_open_on_its_connection_reaches_the_output_at_once", "a_second_health_comes_no_closer_than_500_ms_of_engine_time_to_the_first", "stop_send::"],
  },
  // DP11 show file: each test of show.rs, with a stop and a start of the engine with the show file, and a refused edit that does not save the show file.
  {
    file: "show.rs",
    filters: [],
    also: ["patch_stop_start_the_patch_and_groups_are_there_and_light_up_without_the_library", "a_refused_edit_after_a_save_that_failed_leaves_the_file_as_it_was"],
  },
  // The engine process: a stop that keeps the show file, and the end of a tick that fails.
  { file: "process.rs", filters: [] },
  // The read slice of first_due_frame.rs. Each test of patch.rs and its modules, and of linked_sequences.rs.
  { file: "first_due_frame.rs", filters: [] },
  { file: "patch.rs", filters: [], also: ["a_patched_par_made_red_sends_255_0_0_at_37_on_ddp_and_dmx_and_unpatched_0_0_0"] },
  { file: "linked_sequences.rs", filters: [] },
];

/** The code of a Rust file with no comment: a comment that names a limit is no limit. */
const codeOf = (source: string) =>
  source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .map((line) => line.replace(/(^|\s)\/\/.*$/, "$1"))
    .join("\n");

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

/** A time that only lets a loop look again: at most `SLICE_MS` milliseconds. `None` is no time. */
const isSlice = (argument: string) => {
  if (argument === "None") return true;
  const found = argument.match(/^(?:Some\()?Duration::from_millis\((\d+)\)\)?$/);
  return found !== null && Number(found[1]) <= SLICE_MS;
};

const TIMEOUT = /\btimeout\(/g;
const RECV_TIMEOUT = /\brecv_timeout\(/g;
const SET_TIMEOUT = /\bset_(?:read_|write_)?timeout\(/g;
/** The value of each `--wait` that a test gives to a hardware check: `.args(["--wait", value])` or `.arg("--wait").arg(value)`. */
const WAIT = /"--wait"\s*(?:,|\)\s*\.arg\()\s*([^\]),]+)/g;

/** Runs `cargo test` in a target folder of its own. `cargo test` for `engine-server` replaces the engine program of the browser tests with a program for tests. */
const cargoTest = (args: string[], filters: string[]) =>
  new Promise<{ code: number | null; out: string; err: string }>((done) => {
    const child = spawn("cargo", ["test", ...args, "--", ...filters], {
      env: { ...process.env, CARGO_TARGET_DIR: join(process.cwd(), "target", "test-limits-server") },
    });
    const [out, err] = [[] as Buffer[], [] as Buffer[]];
    child.stdout.on("data", (chunk: Buffer) => out.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => err.push(chunk));
    child.on("close", (code) => done({ code, out: Buffer.concat(out).toString(), err: Buffer.concat(err).toString() }));
  });

/** The line of a test that passed: a module filter finds each test of the module, a name finds the test in any module. */
const passed = (filter: string) =>
  filter.endsWith("::") ? new RegExp(`^test ${filter}\\S+ \\.\\.\\. ok$`, "m") : new RegExp(`^test (?:\\S*::)?${filter} \\.\\.\\. ok$`, "m");

test(
  "no wait and no poll of the engine tests in crates/engine-server/tests has a time limit that no requirement gives: the tests of the named files run in virtual time and wait for the frame or the answer that they check, the tests pass, and a press in the UI still gives the same DMX values at the output, also from the show file",
  { tag: ["@TEST-LIMITS-SERVER", "@SERVER-TESTS-VIRTUAL"] },
  async ({ page, engine: ENGINE, network, show, clock, reopen }, testInfo) => {
    const files = rustFiles(TESTS).map((path) => ({ name: relative(TESTS, path), code: codeOf(readFileSync(path, "utf8")) }));
    expect(files.length, `${TESTS} has Rust files`).toBeGreaterThan(0);

    for (const { name, code } of files) {
      // No `HANG_GUARD`, and no deadline from the clock of the computer.
      expect.soft([...code.matchAll(DEADLINE)].map((found) => found[0]), `${name} has a deadline that no requirement gives`).toEqual([]);
      // Each `timeout` and each read timeout is a short read slice of a loop, not a limit.
      expect.soft(firstArgs(code, TIMEOUT).filter((argument) => !isSlice(argument)), `${name} has a timeout that is a limit and not a read slice`).toEqual([]);
      expect.soft(firstArgs(code, SET_TIMEOUT).filter((argument) => !isSlice(argument)), `${name} has a read timeout that is a limit and not a read slice`).toEqual([]);
      // A `recv_timeout` is a window on the clock of the computer. No test has one: it waits for the frame or the answer, in virtual time.
      expect.soft(firstArgs(code, RECV_TIMEOUT), `${name} has a recv_timeout: it must wait for the frame or the answer`).toEqual([]);
      // Each hardware check gets `--wait 0`: no limit.
      expect.soft([...code.matchAll(WAIT)].map((found) => found[1].trim()).filter((value) => value !== '"0"'), `${name} gives a hardware check a --wait that is a limit`).toEqual([]);
      if (!NAMED.some((pattern) => pattern.test(name))) continue;
      // SERVER-TESTS-VIRTUAL: a test in a file that the item names has no wait on the clock of the computer and no engine in real time.
      expect.soft([...code.matchAll(WAIT_ON_THE_CLOCK)].map((found) => found[0]), `${name} waits on the clock of the computer and not for the frame or the answer`).toEqual([]);
      expect.soft([...code.matchAll(REAL_TIME_ENGINE)].map((found) => found[0]), `${name} starts an engine in real time`).toEqual([]);
      if (ENGINE_PROCESS.test(code)) expect.soft(code, `${name} starts the engine process with no --clock virtual`).toMatch(VIRTUAL_PROCESS);
    }
    const codeIn = (name: string) => files.find((file) => file.name === name)?.code ?? "";
    // The hardware checks give `--wait`: with no `--wait`, the script waits 20 s and then stops.
    expect.soft([...codeIn("scenarios/wire/hardware_checks.rs").matchAll(WAIT)].map((found) => found[1].trim()), "scenarios/wire/hardware_checks.rs gives the hardware checks --wait 0").toEqual(['"0"']);
    // `show_outputs.rs` and `hardware_checks.rs` check deltas: no fixed count of frames, and no fixed count of seconds.
    for (const name of ["scenarios/wire/show_outputs.rs", "scenarios/wire/hardware_checks.rs"]) expect.soft(codeIn(name), `${name} is in ${TESTS}`).not.toBe("");
    expect.soft([...codeIn("scenarios/wire/show_outputs.rs").matchAll(COUNTED_LOOP)].map((found) => found[0]), "scenarios/wire/show_outputs.rs reads a fixed count of frames").toEqual([]);
    expect.soft([...codeIn("scenarios/wire/hardware_checks.rs").matchAll(SECONDS_OF_THE_CLOCK)].map((found) => found[0]), "scenarios/wire/hardware_checks.rs checks a fixed count of seconds").toEqual([]);
    // The short read slices of the PTY listener loops stay.
    for (const { file, call, slices } of SLICES) {
      const found = firstArgs(codeIn(file), call === "timeout" ? TIMEOUT : SET_TIMEOUT);
      expect.soft(found, `${file} keeps its read slices`).toEqual(expect.arrayContaining(slices));
      if (call === "set_timeout") expect.soft(found, `${file} has only its read slices`).toEqual(slices);
    }

    // The engine tests of the files that the item names, at each read slice, each gate and each kind of limit, run and pass, one target after the other.
    for (const { file, filters, also } of RUNS) {
      const args = targetArgs(join(TESTS, file)) ?? [];
      const run = await cargoTest(args, filters);
      for (const filter of [...filters, ...(also ?? [])]) expect.soft(run.out, `the engine test ${filter} of ${args.join(" ")}`).toMatch(passed(filter));
      expect.soft(run.out, `the result of ${args.join(" ")}`).toMatch(/^test result: ok\. [1-9]\d* passed; 0 failed;/m);
      expect.soft(run.code, `${run.out.slice(-3000)}\n${run.err.slice(-1500)}`).toBe(0);
    }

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
    await expect.poll(() => universe1(ENGINE)).toEqual(REST);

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
    await clock.advance(100);
    await useLayout(page, "Outputs");
    await expect.poll(() => universe1(ENGINE)).toEqual(FULL);
    await expect(debug.locator('[data-channel="1/6"]')).toHaveAttribute("data-value", "255");
    await expect(debug.locator('[data-channel="1/14"]')).toHaveAttribute("data-value", "255");
    await expect(debug.locator('[data-channel="1/21"]')).toHaveAttribute("data-value", "5");

    // DP11 show file: the show file holds Cue stack 1. The desk opens a copy of it in a new engine, and the output is at rest.
    await expect.poll(() => readFileSync(show, "utf8").includes('"Cue stack 1"')).toBe(true);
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
    await again.clock.advance(100);
    await expect.poll(() => universe1(again.engine)).toEqual(REST);

    // A press on the button of Cue stack 1 in Execute starts it: Running shows it, and the output sends 255 at 1/6 and 1/14, and 5 at 1/21.
    await useLayout(page, "Show");
    const button = page.getByRole("region", { name: "Execute" }).getByRole("button", { name: "Cue stack 1", exact: true });
    await expect(button).toHaveCount(1);
    await button.click();
    await expect(page.getByRole("region", { name: "Running" })).toContainText("Cue stack 1");
    await again.clock.advance(100);
    await expect.poll(() => universe1(again.engine)).toEqual(FULL);
    await useLayout(page, "Outputs");
    await expect(debugAgain.locator('[data-channel="1/6"]')).toHaveAttribute("data-value", "255");
    await expect(debugAgain.locator('[data-channel="1/14"]')).toHaveAttribute("data-value", "255");
    await expect(debugAgain.locator('[data-channel="1/21"]')).toHaveAttribute("data-value", "5");
  },
);
