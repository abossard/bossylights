// `npm run app`: builds Bossylights.app with the shell, the built UI and the engine program, and checks both programs in it.
// `npm run test:app` (`--test`): builds Bossylights Test.app, and runs `e2e/app.spec.ts` with it. The app has the hooks of the tests, a WebDriver server and an identifier of its own.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { cargoBuild, tauriBuild } from "./cargo-build.mjs";

const testApp = process.argv.includes("--test");

// About Bossylights names the time of this build and its commit, and each result of Doctor names the commit.
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const commit = git("rev-parse", "--short", "HEAD") + (git("status", "--porcelain") ? ", changed" : "");
const built = new Date().toLocaleString("en-GB", { dateStyle: "long", timeStyle: "short" }).replace(" at ", ", ");

// Tauri takes the engine program from the folder in shell/tauri.bundle.json, with the target in its name.
const engine = cargoBuild(["-p", "engine-server", "--release"])["bossylights-engine"];
const target = execFileSync("rustc", ["--print", "host-tuple"], { encoding: "utf8" }).trim();
mkdirSync("target/sidecar", { recursive: true });
copyFileSync(engine, `target/sidecar/bossylights-engine-${target}`);

// A release names its version: `BOSSYLIGHTS_VERSION=1.2.3 npm run app`.
const version = process.env.BOSSYLIGHTS_VERSION;
const versionConfig = version ? ["--config", JSON.stringify({ version })] : [];

tauriBuild(["--config", "shell/tauri.bundle.json", ...versionConfig, ...(testApp ? ["--config", "shell/tauri.test.json", "--features", "test-app"] : [])], commit, built);

const app = join(dirname(engine), "bundle/macos", testApp ? "Bossylights Test.app" : "Bossylights.app");
if (testApp) {
  execFileSync("node", ["scripts/e2e-run.mjs", "--project", "app"], { stdio: "inherit", env: { ...process.env, E2E_APP: app } });
} else {
  const programs = join(app, "Contents/MacOS");
  execFileSync("node", ["scripts/check-release-shell.mjs", join(programs, "bossylights"), join(programs, "bossylights-engine")], { stdio: "inherit" });
}
