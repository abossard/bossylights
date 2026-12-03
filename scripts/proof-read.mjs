// The one action that reads for the proof table (#499): the list of rows, the scenario tests of the engine,
// the tests that Playwright lists for the app and for the catalog, and the results of the last run of the app tests.
// `check-proof.mjs`, `check-proof-count.mjs`, `print-proof.mjs` and `proof-page.mjs` use it.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { SCENARIOS_FILE, hashed, helpers, modules } from "./plants.mjs";
import { CONFIGS, LIST, OUTPUT, RESULTS, levelOf, playwrightTests, results, rows, rustTests, unreadConfigs } from "./proof.mjs";
import { TRIED, lights, readTried } from "./tried.mjs";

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

// The files of a pattern that git holds.
function gitFiles(pattern) {
  const run = spawnSync("git", ["ls-files", pattern], { encoding: "utf8" });
  if (run.error) throw run.error;
  return run.stdout.split("\n").filter(Boolean);
}

// The sources, each engine test and each app test with the hash of the plant run (`plants.mjs`).
function withHashes(sources) {
  const tests = sources.flatMap((source) => source.tests);
  const shared = helpers(modules(readFileSync(SCENARIOS_FILE, "utf8")), tests, gitFiles("e2e"));
  const paths = new Set([...Object.values(shared).flat(), ...tests.filter((test) => Object.hasOwn(shared, test.level)).map((test) => test.file)]);
  const texts = Object.fromEntries([...paths].map((path) => [path, readFileSync(path, "utf8")]));
  return sources.map((source) => ({ ...source, tests: hashed(source.tests, texts, shared) }));
}

// The real light of each row (`lights`): the owner's trials of `TRIED`, with the test files of today.
function light(list, tests) {
  const paths = new Set(tests.filter((test) => test.level === "engine" || test.level === "app").map((test) => test.file));
  const texts = Object.fromEntries([...paths].map((path) => [path, readFileSync(path, "utf8")]));
  return lights(list, tests, texts, readTried(existsSync(TRIED) ? readFileSync(TRIED, "utf8") : null, list).entries);
}

// { list, sources: [{ source, tests }], unread: the lines of `unreadConfigs`, light: the result of `lights` }.
// An engine test and an app test have a `hash`.
export function read() {
  const list = rows(readFileSync(LIST, "utf8"));
  const sources = withHashes([{ source: SCENARIOS, tests: scenarioTests() }, ...CONFIGS.map((config) => ({ source: config, tests: listed(config) }))]);
  return { unread: unreadConfigs(gitFiles("*playwright*.config.ts")), list, sources, light: light(list, sources.flatMap((source) => source.tests)) };
}
