import { defineConfig } from "@playwright/test";
// Free ports for every run (`e2e/ports.ts`): next to `npm run dev` and next to another run.
// Each test starts its own engine (`e2e/engine.ts`), so the tests run in parallel.
import { UI, UI_PORT } from "./e2e/ports";

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  // A limit of 30 minutes for a test only catches a hang (HANG-STOP). An expect has no limit: a test ends on its event.
  timeout: 1_800_000,
  expect: { timeout: 0 },
  // One cargo build of the shell and the engine before the workers start (`e2e/programs.ts`).
  globalSetup: "./e2e/programs.ts",
  // The results file keeps the picture path for each test. The test report tells each step in operator words, with a picture and the DMX channels that changed (Q59). Its folder is `reports/latest`.
  reporter: [[process.env.CI ? "dot" : "list"], ["json", { outputFile: "test-results/results.json" }], ["./e2e/report.ts", { outputFolder: "reports" }]],
  use: { baseURL: UI, browserName: "chromium", screenshot: "on" },
  projects: [
    { name: "page", testIgnore: "shell.spec.ts" },
    // The shell tests share one engine address, one test after the other.
    { name: "shell", testMatch: "shell.spec.ts", fullyParallel: false },
  ],
  webServer: { command: `vite ui --port ${UI_PORT} --strictPort`, url: UI },
});
