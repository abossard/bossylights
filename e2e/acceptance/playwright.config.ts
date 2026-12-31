// The acceptance tests (`acceptance/`): each test has its own engine, and all have one finished build of the window. `build.sh` makes both.
import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { UI, UI_PORT } from "../ports";

const root = resolve(import.meta.dirname, "../..");
const built = resolve(root, "harness/out/acceptance");
process.chdir(root); // the engine finds its folders from here
process.env.E2E_PROGRAMS ??= JSON.stringify({ "bossylights-engine": `${built}/bossylights-engine` });
if (!existsSync(`${built}/window/desk.html`)) throw new Error("Run e2e/acceptance/build.sh first");

export default defineConfig({
  // The MCP server (`mcp.mjs`) has the steps of `look` in a folder of its own.
  testDir: process.env.ACCEPTANCE_TESTS ?? resolve(root, "acceptance/tests"),
  outputDir: process.env.ACCEPTANCE_RESULTS ?? `${built}/results`,
  tsconfig: resolve(root, "e2e/tsconfig.json"),
  fullyParallel: true,
  workers: 2,
  timeout: 20_000,
  globalTimeout: 120_000,
  reporter: process.env.ACCEPTANCE_RESULTS ? "json" : "list",
  use: { baseURL: UI, browserName: "chromium", screenshot: "off" },
  webServer: { command: `node_modules/.bin/vite preview ui --outDir ${built}/window --host 127.0.0.1 --port ${UI_PORT} --strictPort`, cwd: root, url: `${UI}/desk.html` },
});
