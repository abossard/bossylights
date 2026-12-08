import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:5190",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
    launchOptions: { args: process.platform === "darwin" ? ["--use-angle=metal"] : [] },
  },
  webServer: {
    command: "npm run dev",
    url: "http://127.0.0.1:5190",
    reuseExistingServer: true,
    timeout: 30_000,
  },
  projects: [
    {
      name: "phone",
      use: {
        ...devices["Pixel 7"],
      },
    },
    {
      name: "desktop",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 1000 },
      },
    },
  ],
});
