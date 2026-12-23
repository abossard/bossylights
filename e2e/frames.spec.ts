import { expect, test } from "./engine";
import { useLayout } from "./layout";
import type { FullConfig, TestCase, TestResult } from "@playwright/test/reporter";
import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, join, resolve } from "node:path";
import { framePeriod, query } from "./api";
import { frameLogIn, type Frame } from "./frames";
import TestReport from "./report";
import { recordSteps } from "./steps";
import { plugWidget } from "./widget";

const DIMMER = { maker: "Proel", model: "Analogue Dimmer 6Ch", mode: "1Ch Group Mode" };
const ADDRESS = 24;

// REC-FRAMES (Q59): a DMX USB Pro and a DDP device record each frame that they get, with its time and its sequence number, in the frame log of the test.
// The operator adds both on universe 1, patches a dimmer at the free address 1/24 of the garage rig (Q58), and sets its intensity to full.
// The fixture `frames` gives the frames of both devices: 0 at 1/24 until the press, then 255. The Mover rests at 5 at 1/21 in each frame.
test("a DMX USB Pro and a DDP device record each frame with its time and its sequence number, and the test reads the frames of both", { tag: ["@REC-FRAMES"] }, async ({ page, engine: ENGINE, adapters, network, frames, clock }, testInfo) => {
  await page.goto(`/?engine=ws://${ENGINE}/api`);
  await expect(page.getByTestId("status")).toHaveText("connected");
  await useLayout(page, "Outputs");
  const addOutput = page.getByRole("button", { name: "Add output" }).locator("..");
  const [widget, device] = [await plugWidget(adapters, "EN000001"), await network.plug("Strip")];
  const of = (name: string): Frame[] => frames().filter((frame) => frame.device === name);
  try {
    // Add the DMX USB Pro on universe 1.
    await addOutput.getByRole("radio", { name: "DMX USB Pro", exact: true }).click();
    await addOutput.getByLabel("First universe", { exact: true }).fill("1");
    await addOutput.getByRole("button", { name: "Add output" }).click();
    await expect(page.getByTestId("outputs").getByRole("listitem").filter({ hasText: "DMX USB Pro" })).toHaveCount(1);

    // Add the DDP device that the desk finds on universe 1.
    await expect(addOutput.getByRole("radio", { name: `DDP ${device.address}`, exact: true })).toHaveCount(1);
    await addOutput.getByRole("radio", { name: `DDP ${device.address}`, exact: true }).click();
    await addOutput.getByLabel("First universe", { exact: true }).fill("1");
    await addOutput.getByRole("button", { name: "Add output" }).click();
    await expect(page.getByTestId("outputs").getByRole("listitem").filter({ hasText: `DDP to ${device.address}` })).toHaveCount(1);

    // Both devices record frames of universe 1: the Mover at 5 at 1/21.
    await clock.advance(await framePeriod(ENGINE));
    expect(of(widget.name).at(-1)?.channels[20]).toBe(5);
    expect(of(device.name).at(-1)?.channels[20]).toBe(5);

    // Patch the dimmer at 1/24, select it in the programmer, and set its intensity to full.
    await useLayout(page, "Patch");
    const patch = page.getByRole("region", { name: "Patch" });
    await patch.getByLabel("Fixture type", { exact: true }).fill("Analogue Dimmer");
    await patch.getByRole("option", { name: `${DIMMER.maker} ${DIMMER.model}` }).click();
    await patch.getByRole("radio", { name: DIMMER.mode }).click();
    await patch.getByLabel("Universe", { exact: true }).fill("1");
    await patch.getByLabel("Address", { exact: true }).fill(String(ADDRESS));
    await patch.getByRole("button", { name: "Add fixture" }).click();
    await expect(patch.getByRole("listitem").filter({ hasText: DIMMER.model })).toHaveCount(1);
    const [patched] = (await query(ENGINE)).patch.filter((p) => p.model === DIMMER.model);
    await useLayout(page, "Programmer");
    const programmer = page.getByRole("region", { name: "Programmer" });
    await programmer.getByRole("button", { name: patched.name, exact: true }).click();
    const intensity = programmer.getByRole("slider", { name: "Intensity" });
    await intensity.focus();
    const beforePress = frames();
    await intensity.press("End");
    await expect(intensity).toHaveAttribute("aria-valuenow", "100");

    // Each device records the full intensity, 255 at 1/24.
    await clock.advance(await framePeriod(ENGINE));
    expect(of(widget.name).at(-1)?.channels[ADDRESS - 1]).toBe(255);
    expect(of(device.name).at(-1)?.channels[ADDRESS - 1]).toBe(255);
    const recorded = frames();

    for (const name of [widget.name, device.name]) {
      const own = recorded.filter((frame) => frame.device === name);
      // The frames of a device have the numbers 1, 2, 3 and so on, with times in the order that they came, and 512 channels each.
      expect(own.map((frame) => frame.n)).toEqual(own.map((_, at) => at + 1));
      expect(own.every((frame, at) => at === 0 || frame.received >= own[at - 1].received)).toBe(true);
      expect(own.every((frame) => frame.channels.length === 512 && frame.channels[20] === 5)).toBe(true);
      // 1/24 is 0 until a frame after the press, then 255 in each frame.
      const full = own.findIndex((frame) => frame.channels[ADDRESS - 1] === 255);
      expect(full).toBeGreaterThan(0);
      expect(full).toBeGreaterThanOrEqual(beforePress.filter((frame) => frame.device === name).length);
      expect(own.map((frame) => frame.channels[ADDRESS - 1])).toEqual(own.map((_, at) => (at < full ? 0 : 255)));
    }

    // The DDP device records the sequence number of each frame: 1 to 15, then 1 again. A DMX USB Pro message has no sequence number.
    const sequence = recorded.filter((frame) => frame.device === device.name).map((frame) => frame.seq!);
    expect(sequence.every((seq, at) => seq >= 1 && seq <= 15 && (at === 0 || seq === (sequence[at - 1] % 15) + 1))).toBe(true);
    expect(recorded.filter((frame) => frame.device === widget.name).every((frame) => frame.seq === undefined)).toBe(true);

    // The frame log of the test has one line for each frame, in the output folder of the test. A line has the bytes as hex, or "same" when they did not change at that device.
    // A line with the engine time `t` of a frame has no time of receipt: it is not a frame.
    const lines = readFileSync(frameLogIn(testInfo.outputPath()), "utf8").trim().split("\n").map((line) => JSON.parse(line)).filter(({ received }) => received !== undefined);
    expect(lines.slice(0, recorded.length).map(({ device, n, seq, received }) => ({ device, n, seq, received }))).toEqual(recorded.map(({ device, n, seq, received }) => ({ device, n, seq, received })));
    const before = new Map<string, string>();
    recorded.forEach((frame, at) => {
      const same = before.get(frame.device) === frame.channels.join();
      before.set(frame.device, frame.channels.join());
      expect(lines[at]).toEqual(expect.objectContaining(same ? { same: 1 } : { data: Buffer.from(frame.channels).toString("hex") }));
    });
  } finally {
    await widget.unplug();
  }
});


// REC-FRAMES (Q59): the report writes the text and the time of each step from the start of its test, and the channels that changed between 2 steps.
// A step has a picture only in a report run: the report then has one picture file for each step, and a step with no picture says so.
// It keeps 2 runs: `latest` and `previous`. A third run removes the first.
// The file `load.json` has the load report of each engine of a test and its longest waits. The page shows the longest waits of the run, each with what the test waited for.
test("the report writes the time of each step and the channels that changed, and keeps the last 2 runs", { tag: ["@REC-FRAMES"] }, async ({}, testInfo) => {
  const folder = testInfo.outputPath("reports");
  const started = Date.parse("2026-12-11T10:00:00Z");
  /** The picture file of step `at` of a report run: its own file in the output folder of the test, with the signature of a PNG file and its number. */
  const taken = (at: number) => {
    const file = testInfo.outputPath(`step-${at + 1}.png`);
    writeFileSync(file, Buffer.from([0x89, 0x50, 0x4e, 0x47, at + 1]));
    return file;
  };
  const run = (name: string, outputFolder = "reports", pictures = false) => {
    const report = new TestReport({ outputFolder });
    report.onBegin({ configFile: testInfo.outputPath("playwright.config.ts") } as FullConfig);
    const steps = [
      { step: "Open the UI", time: started + 250, until: started + 1500, waits: { answer: { count: 2, total: 1200, longest: 900 } }, outputs: [{ output: 1, channels: { "1/21": 5 } }] },
      { step: `Press ${name}`, time: started + 1500, outputs: [{ output: 1, channels: { "1/21": 5, "1/24": 255 } }] },
    ].map((step, at) => (pictures ? { ...step, picture: taken(at) } : step));
    const test = { titlePath: () => ["", "frames.spec.ts", name], location: { file: "frames.spec.ts", line: 1 } } as unknown as TestCase;
    const result = { status: "passed", startTime: new Date(started), steps: [], attachments: [{ name: "steps", body: Buffer.from(JSON.stringify(steps)) }, { name: "load", body: Buffer.from('{"Load":{}}') }] } as unknown as TestResult;
    report.onTestEnd(test, result);
    report.onEnd();
  };
  /** The text, the time and the DMX values of each step of the test `name` in dmx.json. */
  const told = (name: string) => [
    {
      test: name,
      steps: [
        { step: "Open the UI", seconds: 0.25, outputs: [{ output: 1, channels: { "1/21": 5 } }] },
        { step: `Press ${name}`, seconds: 1.5, outputs: [{ output: 1, channels: { "1/21": 5, "1/24": 255 } }] },
      ],
    },
  ];
  const page = (run: string, outputFolder = "reports") => readFileSync(join(testInfo.outputPath(outputFolder), run, "index.html"), "utf8");
  const dmx = (run: string, outputFolder = "reports") => JSON.parse(readFileSync(join(testInfo.outputPath(outputFolder), run, "dmx.json"), "utf8"));
  const files = (run: string, outputFolder = "reports") => readdirSync(join(testInfo.outputPath(outputFolder), run)).sort();

  run("Go");
  expect(page("latest")).toContain("0.250 s: Open the UI");
  expect(page("latest")).toContain("1.500 s: Press Go");
  expect(page("latest")).toContain("Output 1: 1/24 0 → 255");
  expect(JSON.parse(readFileSync(join(folder, "latest", "dmx.json"), "utf8"))[0].steps.map(({ seconds }: { seconds: number }) => seconds)).toEqual([0.25, 1.5]);
  expect(existsSync(join(folder, "previous"))).toBe(false);

  // A step with no picture shows its text, its time and its changed channels, and the line that says that this run has no picture. The report folder has no picture file.
  expect(page("latest").split("No picture in this run").length - 1).toBe(2);
  expect(page("latest")).not.toContain("<img");
  expect(files("latest")).toEqual(["dmx.json", "index.html", "load.json"]);
  expect(dmx("latest")).toEqual(told("Go"));
  const wait = { test: "Go", step: "Open the UI", from: started + 250, took: 1250, waits: { answer: { count: 2, total: 1200, longest: 900 } } };
  const { tests } = JSON.parse(readFileSync(join(folder, "latest", "load.json"), "utf8"));
  expect(tests).toEqual([{ test: "Go", status: "passed", engines: [{ Load: {} }], start: 250, longest: [wait, expect.objectContaining({ step: "Press Go", took: 0 })] }]);
  expect(page("latest")).toContain("1.25 s after the step Open the UI");
  expect(page("latest")).toContain("Answers of the engine: 2 in 1.20 s, the longest 0.90 s");

  run("Back");
  expect(page("latest")).toContain("1.500 s: Press Back");
  expect(page("previous")).toContain("1.500 s: Press Go");

  run("Release");
  expect(page("latest")).toContain("1.500 s: Press Release");
  expect(page("previous")).toContain("1.500 s: Press Back");
  expect(page("previous")).not.toContain("Press Go");

  // A report run: each step has its picture file in the report folder, next to the same text, time and changed channels. The file of dmx.json has no picture.
  run("Go", "pictures", true);
  expect(files("latest", "pictures")).toEqual(["1-1.png", "1-2.png", "dmx.json", "index.html", "load.json"]);
  for (const at of [0, 1]) {
    expect(readFileSync(join(testInfo.outputPath("pictures"), "latest", `1-${at + 1}.png`))).toEqual(readFileSync(testInfo.outputPath(`step-${at + 1}.png`)));
    expect(page("latest", "pictures")).toContain(`<img src="1-${at + 1}.png" alt="">`);
  }
  expect(page("latest", "pictures")).not.toContain("No picture in this run");
  expect(page("latest", "pictures")).toContain("0.250 s: Open the UI");
  expect(page("latest", "pictures")).toContain("1.500 s: Press Go");
  expect(page("latest", "pictures")).toContain("Output 1: 1/24 0 → 255");
  expect(dmx("latest", "pictures")).toEqual(told("Go"));
});

// STEP-PICTURES-ON-DEMAND (Q59): the step record of a test keeps the text, the time and the DMX values of each step, and a picture of the page only in a report run.
// The operator opens the UI, finds a DDP device, and adds its output on universe 1. The garage rig at rest sends 5 at 1/21 (Q58). Only a failed test keeps the picture of Playwright.
for (const pictures of [false, true]) {
  test(
    `the step record keeps the text, the time and the DMX values of each step, and ${pictures ? "a picture of each step in a report run" : "no picture in a run that is no report run"}`,
    { tag: ["@REC-FRAMES"] },
    async ({ browser, baseURL, engine: ENGINE, network, clock }, testInfo) => {
      expect(testInfo.project.use.screenshot).toBe("only-on-failure");
      const context = await browser.newContext({ baseURL });
      const recording = await recordSteps(context, ENGINE, testInfo, pictures);
      const page = await recording.context.newPage();
      const device = await network.plug("Strip");
      await page.goto(`/?engine=ws://${ENGINE}/api`);
      await expect(page.getByTestId("status")).toHaveText("connected");
      await useLayout(page, "Outputs");
      const addOutput = page.getByRole("button", { name: "Add output" }).locator("..");
      await expect(addOutput.getByRole("radio", { name: `DDP ${device.address}`, exact: true })).toHaveCount(1);
      await addOutput.getByRole("radio", { name: `DDP ${device.address}`, exact: true }).click();
      await addOutput.getByLabel("First universe", { exact: true }).fill("1");
      await addOutput.getByRole("button", { name: "Add output" }).click();
      await expect(page.getByTestId("outputs").getByRole("listitem").filter({ hasText: `DDP to ${device.address}` })).toHaveCount(1);
      // The last step ends after the output sent frames: the DMX values of the step are the garage rig at rest.
      await clock.advance(await framePeriod(ENGINE));
      const steps = await recording.end();
      await context.close();

      expect(steps.map(({ step }) => step)).toEqual(["Open the UI", "Press Outputs", `Press DDP ${device.address}`, "Type 1 in First universe", "Press Add output"]);
      expect(steps.every(({ time }, at) => at === 0 || time >= steps[at - 1].time)).toBe(true);
      expect(steps.slice(0, -1).map(({ outputs }) => outputs)).toEqual([[], [], [], []]);
      expect(steps.at(-1)!.outputs).toEqual([{ output: expect.any(Number), channels: { "1/21": 5 } }]);

      const pictureFiles = readdirSync(testInfo.outputPath()).filter((file) => file.endsWith(".png"));
      if (pictures) {
        expect(steps.map(({ picture }) => picture)).toEqual(steps.map((_, at) => testInfo.outputPath(`step-${at + 1}.png`)));
        expect(pictureFiles.sort()).toEqual(steps.map((_, at) => `step-${at + 1}.png`));
        for (const file of pictureFiles) expect(readFileSync(testInfo.outputPath(file)).subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
      } else {
        expect(steps.map(({ picture }) => picture)).toEqual(steps.map(() => undefined));
        expect(pictureFiles).toEqual([]);
      }
    },
  );
}

// STEP-PICTURES-ON-DEMAND (Q59): the flag `--pictures` of the command of the browser tests makes the report run. A run of a test with one press has one picture file in its report with the flag, and none without it.
for (const [flag, pictures] of [[[], false], [["--pictures"], true]] as const) {
  test(`a run ${pictures ? "with the flag --pictures has a picture of the step in its report" : "with no flag has no picture of the step, and its report says so"}`, { tag: ["@REC-FRAMES"] }, async ({}, testInfo) => {
    test.slow();
    const folder = testInfo.outputPath("nested");
    mkdirSync(folder, { recursive: true });
    const config = join(folder, "playwright.config.ts");
    // The run inside this test has the limits of this run.
    writeFileSync(config, `import { defineConfig } from "@playwright/test";\nimport suite from ${JSON.stringify(resolve("playwright.config.ts"))};\nconst { timeout, expect } = suite;\nexport default defineConfig({ timeout, expect, testDir: ".", outputDir: ${JSON.stringify(join(folder, "results"))}, reporter: [[${JSON.stringify(resolve("e2e/report.ts"))}, { outputFolder: "reports" }]], use: { browserName: "chromium" } });\n`);
    writeFileSync(
      join(folder, "press.spec.ts"),
      `import { test } from ${JSON.stringify(resolve("e2e/engine"))};\ntest("press", async ({ page }) => {\n  await page.setContent("<button>Go</button>");\n  await page.getByRole("button", { name: "Go" }).click();\n});\n`,
    );
    // The run of Playwright inside this test has its own output folder: Playwright empties its output folder at the start, and the default one is `test-results` of this checkout.
    // It has the environment of this run, but not the marks of this worker.
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(PW_|PLAYWRIGHT_|TEST_)/.test(name)));
    env.PATH = [resolve("node_modules/.bin"), env.PATH].join(delimiter);
    const nested = await new Promise<{ code: number; output: string }>((done) =>
      execFile(process.execPath, ["scripts/e2e-run.mjs", ...flag, "--config", config], { env, encoding: "utf8" }, (error, stdout, stderr) =>
        done({ code: error ? Number(error.code) : 0, output: `${stdout}${stderr}` }),
      ),
    );
    expect(nested.code, nested.output).toBe(0);

    const latest = join(folder, "reports", "latest");
    const index = readFileSync(join(latest, "index.html"), "utf8");
    expect(index).toMatch(/\d+\.\d{3} s: Press Go/);
    expect(JSON.parse(readFileSync(join(latest, "dmx.json"), "utf8")).map(({ steps }: { steps: Array<{ step: string }> }) => steps.map(({ step }) => step))).toEqual([["Press Go"]]);
    const pictureFiles = readdirSync(latest).filter((file) => file.endsWith(".png"));
    if (pictures) {
      expect(pictureFiles).toEqual(["1-1.png"]);
      expect(readFileSync(join(latest, "1-1.png")).subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
      expect(index).toContain('<img src="1-1.png" alt="">');
      expect(index).not.toContain("No picture in this run");
    } else {
      expect(pictureFiles).toEqual([]);
      expect(index).toContain("No picture in this run");
      expect(index).not.toContain("<img");
    }
  });
}
