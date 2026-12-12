import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { connect, query, sent } from "../api";
import { expect, test } from "../engine";
import { useLayout } from "../layout";
import { targetArgs } from "../rust-tests";

// LIBRARY-SAME-FRAME (FR10 monitoring, DP10.1 decoder, DP2 rig library): every client sees the same library in the same frame, and the Rust test of this rule runs on the virtual clock.
// The test `every_client_sees_the_same_library_in_the_same_frame` has no UI path: it reads the pictures that the engine sends on the wire. So this test reads its source and runs it.
// The engine of the test starts with `--clock virtual`, so its engine time stands still until a command or an advance. It compares the last picture of each frame, because a frame can have 2 pictures:
// `Reading::look` sends the second one when the library or a found device changes. The test has no copies of the definitions and no fixed count of pictures: the clock gives the frames.
// The second picture stays. The operator finds a DDP device and a fixture type while the engine time stands still, patches the dimmer from the library, and sets its Intensity to 100%.
// Two clients that ask the engine see the same frame and the same library, and the debug mode of the output shows the exact DMX values.

const FILE = "crates/engine-server/tests/library.rs";
const NAME = "every_client_sees_the_same_library_in_the_same_frame";
const SERVER = "crates/engine-server/src/lib.rs";
const DIMMER = { maker: "Proel", model: "Analogue Dimmer 6Ch", mode: "1Ch Group Mode" };
const ADDRESS = 24;

/** The code of a Rust source with no comment: a comment that names a count is no count. */
const codeOf = (source: string) =>
  source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .map((line) => line.replace(/(^|\s)\/\/.*$/, "$1"))
    .join("\n");

/** The code of one Rust test: from its `fn` to the closing brace at the indent of the `fn`. */
const bodyOf = (code: string, name: string): string => {
  const at = code.search(new RegExp(`\\bfn ${name}\\(`));
  if (at < 0) return "";
  const indent = code.slice(code.lastIndexOf("\n", at) + 1, at).match(/^\s*/)?.[0] ?? "";
  return code.slice(at, code.indexOf(`\n${indent}}\n`, at) + indent.length + 3);
};

/** The engine starts with the virtual clock: the arguments `"--clock", "virtual"`. */
const VIRTUAL = /"--clock"\s*,\s*"virtual"/;
/** A number that no requirement gives: a loop from 0 to a number (the 50 copies of the definitions), and a count compared with a number (`< 5`, `< 200`). */
const FIXED = /\b0\.\.=?\s*\d+|\.count\(\)\s*[<>]=?\s*\d|(?<![-=])[<>]=?\s*(?:5|200)\b/;
/** The first picture of a frame wins: a search from the start for the frame. */
const FIRST_WINS = /\.iter\(\)\s*\.(?:find|position)\(\s*\|[^|\n]*\|[^)\n]*\bframe\b/;
/** The last picture of a frame wins: a search from the end, the last item, or a map that a later picture replaces. */
const LAST_WINS = /\.rfind\(|\.rev\(\)|\.last\(\)|\.insert\(|\.and_modify\(|\.collect::<\s*(?:BTreeMap|HashMap)/;
/** An assert that the engine had a picture `"Reading"`. The folder can be read before the client looks, so the result hangs on the threads. */
const NEEDS_READING = /assert!\([^;]*\.any\([^;]*"Reading"/;
/** `Reading::look` sends a picture when the finds change, also in the same frame. */
const SECOND_PICTURE = /Finds::of\([^)]*\)\s*!=\s*\w+\.finds/;

/** Runs `cargo test` in a target folder of its own. `cargo test` for `engine-server` replaces the engine program of the browser tests with a program for tests. */
const cargoTest = (args: string[], names: string[]) =>
  new Promise<{ code: number | null; out: string; err: string }>((done) => {
    const child = spawn("cargo", ["test", ...args, "--", ...names, "--exact"], {
      env: { ...process.env, CARGO_TARGET_DIR: join(process.cwd(), "target", "library-same-frame") },
    });
    const [out, err] = [[] as Buffer[], [] as Buffer[]];
    child.stdout.on("data", (chunk: Buffer) => out.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => err.push(chunk));
    child.on("close", (code) => done({ code, out: Buffer.concat(out).toString(), err: Buffer.concat(err).toString() }));
  });

test(
  "every client sees the same library in the same frame: the Rust test runs on the virtual clock and compares the last picture of each frame with no fixed counts, and the operator finds a device and a fixture type while the engine time stands still, patches the dimmer from the library and sees 255 at 1/24",
  { tag: ["@LIBRARY-SAME-FRAME"] },
  async ({ page, engine: ENGINE, network, clock }) => {
    // The Rust test: the engine starts with the virtual clock, no fixed count is there, and the last picture of each frame is the one that is compared.
    const body = bodyOf(codeOf(readFileSync(FILE, "utf8")), NAME);
    expect(body, `${FILE} has the test ${NAME}`).not.toEqual("");
    expect.soft(body, `${NAME} starts the engine with --clock virtual`).toMatch(VIRTUAL);
    expect.soft(body.match(FIXED)?.[0], `${NAME} has a number that no requirement gives: the copies of the definitions, or a fixed count of pictures`).toBeUndefined();
    expect.soft(body.match(FIRST_WINS)?.[0], `${NAME} compares the first picture of a frame, and a frame can have a second one`).toBeUndefined();
    expect.soft(body, `${NAME} compares the last picture of each frame`).toMatch(LAST_WINS);
    expect.soft(body.match(NEEDS_READING)?.[0], `${NAME} asserts that a client saw the picture Reading, and the folder can be read before the client looks`).toBeUndefined();
    // The second picture of the same frame stays: `Reading::look` still sends it when the finds change.
    expect.soft(codeOf(readFileSync(SERVER, "utf8")), `${SERVER} keeps the second picture of the same frame in Reading::look`).toMatch(SECOND_PICTURE);

    // The Rust test passes, in the target that compiles its file.
    const args = targetArgs(FILE) ?? [];
    const run = await cargoTest(args, [NAME]);
    expect.soft(run.out, `the module test ${NAME} of ${args.join(" ")}`).toMatch(new RegExp(`^test (?:\\S*::)?${NAME} \\.\\.\\. ok$`, "m"));
    expect.soft(run.out, `the result of ${args.join(" ")}`).toMatch(/^test result: ok\. 1 passed; 0 failed;/m);
    expect.soft(run.code, `${run.out.slice(-3000)}\n${run.err.slice(-1500)}`).toBe(0);

    // 2 clients that ask the engine see the same frame and the same library. The engine has read its library, and no engine frame ran for the 2 questions.
    const desk = await connect(ENGINE);
    try {
      const [first, second] = [await query(ENGINE), await query(desk)];
      expect(first.library, "the engine has read its library").toEqual({ Read: expect.objectContaining({ read: expect.any(Number), failed: expect.any(Number) }) });
      expect(second.state.frame).toBe(first.state.frame);
      expect(second.library).toEqual(first.library);

      await page.goto(`/?engine=ws://${ENGINE}/api`);
      await expect(page.getByTestId("status")).toHaveText("connected");

      // A DDP device on the network: the operator finds it in Outputs while the engine time stands still. The picture of the same frame has the new find.
      await useLayout(page, "Outputs");
      const addOutput = page.getByRole("button", { name: "Add output" }).locator("..");
      const stoodAt = (await query(ENGINE)).state.frame;
      const device = await network.plug("Strip");
      const found = addOutput.getByRole("radio", { name: `DDP ${device.address}`, exact: true });
      await expect(found).toHaveCount(1);
      expect((await query(ENGINE)).state.frame, "the device reached the UI in the same frame").toBe(stoodAt);

      // The operator adds the output on universe 1 and turns on its debug mode.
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

      /** The DMX values that the output sends on universe 1: the rest value of the Mover at 1/21, the dimmer at 1/24, and the count of channels that are not 0. */
      const universe1 = async () => {
        const { first, bytes } = await sent(ENGINE, output);
        return { first, full: bytes.length >= 512, at21: bytes[20], at24: bytes[ADDRESS - 1], lit: bytes.filter((value) => value !== 0).length };
      };
      // The garage rig at rest: 5 at 1/21 and 0 on each other channel.
      await clock.advance(100);
      await expect.poll(universe1).toEqual({ first: 1, full: true, at21: 5, at24: 0, lit: 1 });

      // The operator finds the dimmer in the fixture library while the engine time stands still, and patches it at universe 1, address 24 in its mode with one channel.
      await useLayout(page, "Patch");
      const patch = page.getByRole("region", { name: "Patch" });
      const standing = (await query(ENGINE)).state.frame;
      await patch.getByLabel("Fixture type", { exact: true }).fill("Analogue Dimmer");
      const option = patch.getByRole("option", { name: `${DIMMER.maker} ${DIMMER.model}` });
      await expect(option).toHaveCount(1);
      expect((await query(ENGINE)).state.frame, "the fixture type reached the UI in the same frame").toBe(standing);
      await option.click();
      await patch.getByRole("radio", { name: DIMMER.mode }).click();
      await patch.getByLabel("Universe", { exact: true }).fill("1");
      await patch.getByLabel("Address", { exact: true }).fill(String(ADDRESS));
      await patch.getByRole("button", { name: "Add fixture" }).click();
      await expect(patch.getByRole("listitem").filter({ hasText: DIMMER.model })).toHaveCount(1);
      const patched = (await query(ENGINE)).patch.filter((entry) => entry.maker === DIMMER.maker && entry.model === DIMMER.model);
      expect(patched.map(({ mode, universe, address }) => ({ mode, universe, address }))).toEqual([{ mode: DIMMER.mode, universe: 1, address: ADDRESS }]);

      // The operator selects the dimmer in the programmer and sets its Intensity to 100%.
      await useLayout(page, "Programmer");
      const programmer = page.getByRole("region", { name: "Programmer" });
      await programmer.getByRole("button", { name: patched[0].name, exact: true }).click();
      const intensity = programmer.getByRole("slider", { name: "Intensity", exact: true });
      await intensity.focus();
      await intensity.press("End");
      await expect(intensity).toHaveAttribute("aria-valuenow", "100");
      await clock.advance(100);

      // The debug mode of the output: 255 at 1/24, the Mover at rest with 5 at 1/21, and 0 on each other channel.
      await useLayout(page, "Outputs");
      await expect.poll(universe1).toEqual({ first: 1, full: true, at21: 5, at24: 255, lit: 2 });
      await expect(debug.locator("[data-channel]")).toHaveCount(2);
      await expect(debug.locator(`[data-channel="1/${ADDRESS}"]`)).toHaveAttribute("data-value", "255");
      await expect(debug.locator('[data-channel="1/21"]')).toHaveAttribute("data-value", "5");

      // The engine time moved on. The 2 clients still see one frame and one library, and the library is the one of the start.
      const [later, again] = [await query(ENGINE), await query(desk)];
      expect(again.state.frame).toBe(later.state.frame);
      expect(again.library).toEqual(later.library);
      expect(later.library).toEqual(first.library);
    } finally {
      desk.close();
    }
  },
);
