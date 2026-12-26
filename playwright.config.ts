import { defineConfig } from "@playwright/test";
// Free ports for every run (`e2e/ports.ts`): next to `npm run dev` and next to another run.
// Each test starts its own engine (`e2e/engine.ts`), so the tests run in parallel.
import { UI, UI_PORT } from "./e2e/ports";
import type { RigName } from "./e2e/rigs";

// The log of WebdriverIO (`app.spec.ts`) has only its errors, and not each request.
process.env.WDIO_LOG_LEVEL ??= "error";

export default defineConfig<{ on: RigName }>({
  testDir: "e2e",
  fullyParallel: true,
  // Long limits: a busy computer makes a run slower and does not fail it (owner, 2026-12-22).
  timeout: 300_000,
  expect: { timeout: 60_000 },
  // One cargo build of the shell and the engine before the workers start (`e2e/programs.ts`).
  globalSetup: "./e2e/programs.ts",
  // The test report tells each step in operator words, with its time and the DMX channels that changed, and with a picture only in a report run (`--pictures`, Q59). Its folder is `reports/latest`. A failed test keeps its picture.
  reporter: [[process.env.CI ? "dot" : "list"], ["json", { outputFile: "test-results/results.json" }], ["./e2e/report.ts", { outputFolder: "reports" }]],
  use: { baseURL: UI, browserName: "chromium", screenshot: "only-on-failure" },
  projects: [
    { name: "page", testIgnore: ["shell.spec.ts", "app.spec.ts"] },
    // The tests with the tag @BOTH-RIGS again, on the theatre rig (`e2e/rigs.ts`).
    { name: "theatre", testIgnore: ["shell.spec.ts", "app.spec.ts"], grep: /@BOTH-RIGS/, use: { on: "theatre" } },
    // The shell tests share one engine address, one test after the other.
    { name: "shell", testMatch: "shell.spec.ts", fullyParallel: false },
    // The app in its bundle: only `npm run test:app` has it, because it builds the app first (DECISIONS.md, App bundle).
    ...(process.env.E2E_APP ? [{ name: "app", testMatch: "app.spec.ts" }] : []),
  ],
  webServer: { command: `vite ui --port ${UI_PORT} --strictPort`, url: UI },
});
