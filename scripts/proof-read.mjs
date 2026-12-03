// The one action that reads for the proof table (#499): the list of rows, the scenario tests of the engine,
// the tests that Playwright lists for the app and for the catalog, and the results of the last run of the app tests.
// `check-proof.mjs`, `check-proof-count.mjs`, `print-proof.mjs` and `proof-page.mjs` use it.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { CONFIGS, LIST, OUTPUT, RESULTS, levelOf, playwrightTests, results, rows, rustTests, unreadConfigs } from "./proof.mjs";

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

// The lines of `results` for each app config that has a results file here: a run of the app tests wrote it,
// or CI brought it from the job that ran them. The file names the folder of the machine that ran.
export function readResults() {
  return Object.values(RESULTS)
    .filter((file) => existsSync(file))
    .flatMap((file) => {
      const json = JSON.parse(readFileSync(file, "utf8"));
      const root = dirname(json.config.configFile);
      return results(json, relative(root, json.config.rootDir), join(root, OUTPUT));
    });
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
