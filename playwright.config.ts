import { defineConfig } from "@playwright/test";
// Free ports for every run (`e2e/ports.ts`): next to `npm run dev` and next to another run.
// Each test starts its own engine (`e2e/engine.ts`), so the tests run in parallel.
import { UI, UI_PORT } from "./e2e/ports";

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  // The results file keeps the picture path for each test. The test report has a picture and the DMX values of each step (Q59).
  reporter: [[process.env.CI ? "dot" : "list"], ["json", { outputFile: "test-results/results.json" }], ["./e2e/report.ts", { outputFolder: "test-results/report" }]],
  use: { baseURL: UI, browserName: "chromium", screenshot: "on" },
  projects: [
    { name: "page", testIgnore: "shell.spec.ts" },
    // The shell tests share one engine address, one test after the other.
    { name: "shell", testMatch: "shell.spec.ts", fullyParallel: false },
  ],
  webServer: { command: `vite ui --port ${UI_PORT} --strictPort`, url: UI },
});
