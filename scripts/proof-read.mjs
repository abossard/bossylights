// The one action that reads for the proof table (#499): the list of rows, the scenario tests of the engine
// and the tests that Playwright lists for the app and for the catalog. `check-proof.mjs`, `check-proof-count.mjs`
// and `print-proof.mjs` use it.
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { CONFIGS, LIST, levelOf, playwrightTests, rows, rustTests, unreadConfigs } from "./proof.mjs";

export const SCENARIOS = "crates/engine-server/tests/scenarios";

// What Playwright would run for one config. It starts no engine and no browser.
function listed(config) {
  const run = spawnSync("npx", ["playwright", "test", "--list", "--reporter=json", "-c", config], { encoding: "utf8", maxBuffer: 64 << 20 });
  if (run.error) throw run.error;
  if (!run.stdout.trim()) throw new Error(`${config}: playwright test --list printed nothing: ${run.stderr.trim()}`);
  const json = JSON.parse(run.stdout);
  return playwrightTests(json, relative(process.cwd(), json.config.rootDir), config, levelOf(config));
}

// The scenario tests of the engine, from a scan of their source.
export function scenarioTests() {
  return readdirSync(SCENARIOS, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".rs"))
    .map((entry) => join(entry.parentPath, entry.name))
    .sort()
    .flatMap((file) => rustTests(file, readFileSync(file, "utf8")));
}

// The Playwright configs that git holds.
function configFiles() {
  const run = spawnSync("git", ["ls-files", "*playwright*.config.ts"], { encoding: "utf8" });
  if (run.error) throw run.error;
  return run.stdout.split("\n").filter(Boolean);
}

// { list, sources: [{ source, tests }], unread: the lines of `unreadConfigs` }
export function read() {
  return {
    unread: unreadConfigs(configFiles()),
    list: rows(readFileSync(LIST, "utf8")),
    sources: [{ source: SCENARIOS, tests: scenarioTests() }, ...CONFIGS.map((config) => ({ source: config, tests: listed(config) }))],
  };
}
