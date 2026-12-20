import { defineConfig } from "@playwright/test";
// Free ports for every run (`e2e/ports.ts`): next to `npm run dev` and next to another run.
// Each test starts its own engine (`e2e/engine.ts`), so the tests run in parallel.
import { UI, UI_PORT } from "./e2e/ports";

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  // The limits of a test and of an expect are the defaults of Playwright (owner, 2026-12-19).
  // One cargo build of the shell and the engine before the workers start (`e2e/programs.ts`).
  globalSetup: "./e2e/programs.ts",
  // The test report tells each step in operator words, with its time and the DMX channels that changed, and with a picture only in a report run (`--pictures`, Q59). Its folder is `reports/latest`. A failed test keeps its picture.
  reporter: [[process.env.CI ? "dot" : "list"], ["json", { outputFile: "test-results/results.json" }], ["./e2e/report.ts", { outputFolder: "reports" }]],
  use: { baseURL: UI, browserName: "chromium", screenshot: "only-on-failure" },
  projects: [
    { name: "page", testIgnore: "shell.spec.ts" },
    // The shell tests share one engine address, one test after the other.
    { name: "shell", testMatch: "shell.spec.ts", fullyParallel: false },
  ],
  webServer: { command: `vite ui --port ${UI_PORT} --strictPort`, url: UI },
});
