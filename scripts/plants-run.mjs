// `npm run plants -- <folder>`: the plant run of the proof table (#499 part 3). It runs the engine tests and the app
// tests on the clean tree, then again under each plant of `proof/plants/`, and writes `<folder>/seen-red.json`:
// which tests an adapter with wrong bytes turned red. The folder also gets the raw output of each run.
// `sha` in the file is the commit of the tree, `url` is the value of `PLANTS_RUN` (the link of the run of CI), or "".
// The tree must be clean. The folder must be outside the tree, and empty or new. The commit in the file is then the
// tree that ran. Each patch is taken back when its run ends, also by an error.
// A run that is killed leaves the plant in the tree. The next start refuses the tree, and
// `git checkout -- crates/outputs` removes the plant.
// Start the run in a worktree of its own, never in one where `verify` runs.
// Exit code 1: the clean run is red, a run is not whole, or a plant turned no test red. Then no file is written.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { PLANTS, SCENARIOS_FILE, executable, folderProblems, modules, report, rustResults, seenRed } from "./plants.mjs";
import { OUTPUT, RESULTS } from "./proof.mjs";
import { read, readResults } from "./proof-read.mjs";

const BIG = 1 << 30;
const PACKAGE = dirname(dirname(SCENARIOS_FILE));

function git(...args) {
  const run = spawnSync("git", args, { encoding: "utf8" });
  if (run.error) throw run.error;
  if (run.status !== 0) throw new Error(`git ${args.join(" ")}: ${run.stderr.trim()}`);
  return run.stdout;
}

// The stdout of a program that must not fail by itself. Its other output goes to the terminal.
function output(command, args, options) {
  const run = spawnSync(command, args, { encoding: "utf8", maxBuffer: BIG, stdio: ["ignore", "pipe", "inherit"], ...options });
  if (run.error) throw run.error;
  return run;
}

// One run of the test set: [{ file, name, status }]. into: the folder for its raw output.
function suites(into) {
  mkdirSync(into, { recursive: true });
  const built = output("cargo", ["test", "--workspace", "--test", "scenarios", "--no-run", "--message-format=json"]);
  if (built.status !== 0) throw new Error("the scenario tests do not build");
  // The script starts the test program, as cargo does: cargo builds again when `RUSTC_BOOTSTRAP` changes.
  // The scenario tests take the engine slot themselves.
  const env = { ...process.env, RUSTC_BOOTSTRAP: "1", CARGO_MANIFEST_DIR: resolve(PACKAGE) };
  const ran = output(executable(built.stdout), ["-Z", "unstable-options", "--format", "json"], { cwd: PACKAGE, env });
  writeFileSync(join(into, "scenarios.jsonl"), ran.stdout);
  const engine = rustResults(ran.stdout, modules(readFileSync(SCENARIOS_FILE, "utf8")));
  // A suite that does not start must not leave the results file of the run before.
  for (const file of Object.values(RESULTS)) rmSync(file, { force: true });
  // As `npm run test:e2e`, but the shell tests run after red page tests too.
  const app = spawnSync("cargo", ["run", "-q", "-p", "engine-slot", "--", "sh", "-c", "npx playwright test; npx playwright test -c playwright.shell.config.ts"], { stdio: "inherit" });
  if (app.error) throw app.error;
  for (const file of Object.values(RESULTS)) if (existsSync(file)) copyFileSync(file, join(into, file.replace(`${OUTPUT}/`, "").replaceAll("/", "-")));
  return [...engine, ...readResults()];
}

// The results of the test set under one plant. The patch is taken back at each end. An error names the plant.
function under(plant, into) {
  const patch = join(PLANTS, `${plant}.patch`);
  const errors = [];
  let results = null;
  git("apply", patch);
  try {
    results = suites(into);
  } catch (error) {
    errors.push(error.message);
  }
  try {
    git("apply", "-R", patch);
  } catch (error) {
    errors.push(error.message);
  }
  if (errors.length > 0) throw new Error(`under the plant ${plant}: ${errors.join(". Also: ")}`);
  return results;
}

function run(folder) {
  const sha = git("rev-parse", "HEAD").trim();
  const tests = read().sources.flatMap((source) => source.tests);
  const plants = readdirSync(PLANTS)
    .filter((file) => file.endsWith(".patch"))
    .sort()
    .map((file) => file.replace(/\.patch$/, ""));
  const install = spawnSync("npx", ["playwright", "install", "chromium"], { stdio: "inherit" });
  if (install.error) throw install.error;
  const clean = suites(join(folder, "clean"));
  const red = seenRed(tests, clean, []).problems;
  if (red.length > 0) return red;
  const planted = plants.map((plant) => ({ plant, results: under(plant, join(folder, plant)) }));
  const seen = seenRed(tests, clean, planted);
  if (seen.problems.length > 0) return seen.problems;
  const changed = git("status", "--porcelain").trim();
  if (changed) return [`the tree has changes after the run: ${changed}`];
  writeFileSync(join(folder, "seen-red.json"), `${JSON.stringify({ sha, url: process.env.PLANTS_RUN ?? "", plants, tests: seen.tests }, null, 2)}\n`);
  for (const line of report(plants, seen.tests)) console.log(line);
  return [];
}

// What stops the run before it starts, then the problems of the run.
function checked(folder) {
  const refused = folderProblems(relative(process.cwd(), folder).split(sep).join("/"), existsSync(folder) ? readdirSync(folder) : []);
  if (refused.length > 0) return refused;
  if (git("status", "--porcelain").trim()) return ["the tree has changes. The plant run needs a clean tree."];
  try {
    return run(folder);
  } catch (error) {
    return [error.message];
  }
}

const folder = process.argv[2];
if (!folder) {
  console.error("usage: npm run plants -- <folder>");
  process.exitCode = 2;
} else {
  const problems = checked(resolve(folder));
  for (const problem of problems) console.error(`plants: ${problem}`);
  process.exitCode = problems.length === 0 ? 0 : 1;
}
