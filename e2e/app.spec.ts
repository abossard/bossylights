// The app of the operator in its bundle (APP-BUNDLE): one test drives its real window. `npm run test:app` builds the test app and runs this file.
// The test app is the release app with the hooks of the tests and a WebDriver server, a name of its own and an identifier of its own: it never takes the place of the desk of the owner.
// The test starts the program in the bundle and never uses `open`: so the app gets the data folder, the ports and the hidden window of the test.
import { expect, test as base } from "@playwright/test";
import { cleanupWdioSession, startWdioSession } from "@wdio/tauri-service";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { DEBUG_ONLY, found, TEST_APP_ONLY } from "../scripts/release-shell.mjs";
import { pictureWhere, query, sent } from "./api";
import { type Collector, openCollector } from "./collector";
import { APP_ENGINE, DRIVER_PORT } from "./ports";
import { gotSteps, inOrder, linesOf, onlyLog, stepsOf } from "./session-log";
import { endEngine, gone, happen, litFolder, programGone, until } from "./shell";

/** The app that `npm run test:app` built a moment ago. With no such app, `playwright.config.ts` has no test here: so no run tests an old app. */
const APP = process.env.E2E_APP!;
const [WINDOW, ENGINE] = ["bossylights", "bossylights-engine"].map((name) => join(APP, "Contents/MacOS", name));

/** The channels of a DDP frame of 1 universe: 170 whole pixels. The Mover has channels 1 to 23, and its colour macro, channel 21, rests at 5. */
const CHANNELS = Array.from({ length: 510 }, (_, at) => at + 1);
const mover = (value: (channel: number) => number) => CHANNELS.map((channel) => (channel <= 23 ? value(channel) : 0));
const REST = mover((channel) => (channel === 21 ? 5 : 0));
const FULL = mover(() => 255);
const ZERO = mover(() => 0);

const test = base.extend<{ collector: Collector; device: Awaited<ReturnType<typeof litFolder>>; window: WebdriverIO.Browser }>({
  /** A collector on this computer. Its address goes to the app only when the operator types it. */
  collector: async ({}, use) => {
    const collector = await openCollector();
    collector.heard.on("request", happen);
    await use(collector);
    await collector.close();
  },
  /** A DDP device that gets universe 1 of the garage rig. The app of the test ended before: then its engine ends too. */
  device: async ({}, use) => {
    const device = await litFolder(APP_ENGINE);
    await use(device);
    await endEngine(APP_ENGINE);
    device.close();
  },
  /** The window of the app, hidden and never in front. At the end the app ends too, when it still runs. */
  window: async ({ device }, use) => {
    const window = await startWdioSession({
      "tauri:options": { application: WINDOW },
      "wdio:tauriServiceOptions": {
        driverProvider: "embedded",
        embeddedPort: DRIVER_PORT,
        logLevel: "error",
        startTimeout: 300_000,
        env: { BOSSYLIGHTS_ENGINE: APP_ENGINE, BOSSYLIGHTS_DATA_DIR: device.data, BOSSYLIGHTS_HIDDEN_WINDOW: "1" },
      },
    });
    window.options.waitforTimeout = 60_000; // as `expect` of the other tests: a busy computer makes a run slower and does not fail it
    await use(window);
    window.options.connectionRetryCount = 0; // an app that ended answers no more
    await cleanupWdioSession(window);
  },
});

test("the app in its bundle opens a window as large as the display. A press in the window changes the DMX values with no collector. With Metrics and traces the same press is in the session log and at the collector. Quit Bossylights makes the outputs dark, and the engine and the app end", { tag: "@APP-BUNDLE" }, async ({ collector, device, window }) => {
  /** A button in the window by its name. */
  const button = (name: string) => window.$(`//button[@aria-label="${name}" or (not(@aria-label) and normalize-space()="${name}")]`);
  const press = async (...names: string[]) => {
    for (const name of names) await button(name).click();
  };
  /** The output has these values: the device gets them, and the engine says that it sent them. */
  const expectOutput = async (levels: number[], what: string) => {
    expect(await device.next(CHANNELS, (now) => isDeepStrictEqual(now, levels)), what).toEqual(levels);
    expect((await sent(APP_ENGINE, 1)).bytes.slice(0, CHANNELS.length), `${what}, as the engine says`).toEqual(levels);
  };
  await test.step("The test app has each name that `npm run app` refuses in the app of the operator", () => {
    const hooks = [...DEBUG_ONLY, ...TEST_APP_ONLY];
    expect(found(readFileSync(WINDOW, "latin1"), hooks)).toEqual(hooks);
  });

  await test.step("The app has its signature, and both programs may ask for the microphone", async () => {
    execFileSync("codesign", ["--verify", "--deep", "--strict", APP], { stdio: "pipe" });
    for (const program of [WINDOW, ENGINE]) expect(execFileSync("codesign", ["-d", "--entitlements", "-", "--xml", program], { encoding: "utf8", stdio: "pipe" }), program).toContain("<key>com.apple.security.device.audio-input</key><true/>");
  });

  await test.step("The app starts", async () => {
    await button("Programmer").waitForExist();
    // The page of a hidden window says that the window has no size, so the WebDriver server in the app gives it.
    const { width, height } = await window.getWindowSize();
    const page = await window.execute(() => ({ visibility: document.visibilityState, focus: document.hasFocus(), display: [screen.availWidth, screen.availHeight] }));
    expect(page, "the window is hidden, and as large as the display without the menu bar and the Dock").toEqual({ visibility: "hidden", focus: false, display: [width, height] });
    expect((await pictureWhere(APP_ENGINE, ({ library }) => library !== "Reading")).library, "the engine reads the fixtures in the bundle").toMatchObject({ Read: { read: expect.any(Number) } });
    expect((await query(APP_ENGINE)).doctor, "each result of Doctor names the commit of this app").toMatchObject({ build: expect.stringMatching(/^[0-9a-f]{7,40}$/) });
  });

  await test.step("The operator sets the Mover to full, with no collector", async () => {
    await expectOutput(REST, "The rig at rest");
    await press("Programmer", "Mover", "Channels", "All", "Full");
    await expectOutput(FULL, "The Mover at full");
  });

  await test.step("The operator selects Metrics and traces, types the address of the collector and sets the Mover to zero", async () => {
    // The view Engine asks the engine only while the window shows. The window of the test stays hidden, so the test tells the page that it shows.
    await window.execute(() => {
      Object.defineProperty(document, "hidden", { configurable: true, value: false });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await press("Engine", "Session log", "Metrics and traces");
    expect(collector.connections(), "nothing goes to the network before the operator types an address").toBe(0);
    const field = window.$('input[aria-label="Collector"]');
    await field.setValue(collector.address);
    await window.keys("Enter");
    await press("Programmer", "Zero");
    await expectOutput(ZERO, "The Mover at zero");
    const lines = await until("the session log has the press", () => linesOf(onlyLog(join(device.data, "session-logs")).text), (all) => all.some(({ press }) => press?.act === "Channels"));
    const { id, start } = lines.find(({ session }) => session)!.session!;
    const [line, ...others] = lines.filter(({ press }) => press?.act === "Channels");
    expect(others).toEqual([]);
    expect(line.press, "the output that has the new values took the press").toMatchObject({ outputs: [{ output: 1 }], waits: [] });
    const steps = inOrder(stepsOf(id, line.n, line.press!));
    const trace = () => inOrder(gotSteps(collector, start).filter((step) => step.trace === steps[0].trace));
    expect(await until("the collector has the press", trace, (got) => got.length > 0)).toEqual(steps);
  });

  await test.step("The operator quits with 2 presses", async () => {
    await press("Full");
    await expectOutput(FULL, "The Mover at full");
    await press("Outputs", "Quit Bossylights");
    await expectOutput(FULL, "One press changes no light");
    await press("Click again to quit: all fixtures go dark");
    await until("the engine ends", () => gone(APP_ENGINE), (ended) => ended);
    await until("the app ends", () => programGone(WINDOW), (ended) => ended);
    expect(await until("the last frame is dark", () => device.levels(CHANNELS), (levels) => isDeepStrictEqual(levels, REST))).toEqual(REST);
  });
});
