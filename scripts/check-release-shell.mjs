// Fails when a release build of the shell or of the engine holds a name of the tests, or the home folder of this computer (see release-shell.mjs).
// `npm run test:release-shell` builds both programs. `npm run app` gives the paths of the 2 programs in its bundle: SHELL ENGINE.
// Runs after the Rust tests: the debug shell is built by then.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { cargoBuild, tauriBuild } from "./cargo-build.mjs";
import { DEBUG_ONLY, releaseEngineViolations, releaseShellViolations } from "./release-shell.mjs";

/** Builds both programs as they go into the app, but makes no app. */
const build = () => {
  tauriBuild(["--no-bundle"]);
  const engine = cargoBuild(["-q", "-p", "engine-server", "--release"])["bossylights-engine"];
  return [join(dirname(engine), "bossylights"), engine];
};
const read = (path) => readFileSync(path, "latin1");

const given = process.argv.slice(2);
const [shell, engine] = given.length ? given : build();

const violations = [
  ...releaseShellViolations(read(shell), read(cargoBuild(["-q", "-p", "shell"]).bossylights), DEBUG_ONLY, homedir()),
  ...releaseEngineViolations(
    read(engine),
    readFileSync("crates/engine-slot/src/lib.rs", "utf8"),
    readFileSync("crates/engine/src/wake.rs", "utf8"),
    readFileSync("crates/engine-server/tests/process/tick_failure.rs", "utf8"),
    ["lib.rs", "clock.rs", "main.rs"].map((file) => readFileSync(`crates/engine-server/src/${file}`, "utf8")).join("\n"),
    homedir(),
  ),
];
for (const v of violations) console.error(`release shell: ${v}`);
console.log(`release shell: ${DEBUG_ONLY.length} debug-only names, ${violations.length} violations`);
process.exit(violations.length ? 1 : 0);
