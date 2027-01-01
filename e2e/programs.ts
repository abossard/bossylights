// The suite builds the shell and the engine and loads the page of the tests one time, before the workers start (`globalSetup` of `playwright.config.ts`).
// A worker starts these programs and does not build them: macOS refuses a program that one build copies while a worker starts it.
import { chromium } from "@playwright/test";
import { cargoBuild } from "../scripts/cargo-build.mjs";
import { UI } from "./ports";

/** Runs a part of the setup, and adds its time in milliseconds to `times`. */
async function timed<T>(times: Record<string, number>, part: string, run: () => T | Promise<T>): Promise<T> {
  const from = Date.now();
  const result = await run();
  times[part] = Date.now() - from;
  return result;
}

/**
 * Builds the shell and the engine, and puts where cargo put them into the environment. The workers read it from there.
 * With `E2E_PROGRAMS` set, it builds nothing and the tests use those programs: { name: path } as JSON.
 * Then it loads the page of the tests: the web server prepares its files at the first load, so no test waits for that.
 * The report of the run reads the time of each part from the environment (`report.ts`).
 */
export default async function setup() {
  const times: Record<string, number> = {};
  process.env.E2E_PROGRAMS ??= JSON.stringify(await timed(times, "build", () => cargoBuild(["-q", "--profile", "browser-tests", "-p", "shell", "-p", "engine-server"])));
  const browser = await timed(times, "browser", () => chromium.launch());
  const page = await browser.newPage();
  page.setDefaultTimeout(0);
  await timed(times, "page", async () => {
    await page.goto(`${UI}/desk.html`);
    await page.getByTestId("status").waitFor({ state: "attached" });
  });
  await browser.close();
  process.env.E2E_SETUP = JSON.stringify(times);
}

/** Where cargo put each program: { name: path }. */
export const programs = (): Record<string, string> => JSON.parse(process.env.E2E_PROGRAMS!);
