// Fails when a release build of the shell holds a debug-only test hook, or the release engine
// names the test-only engine slot (see release-shell.mjs).
// Runs after the Rust tests: the debug shell is built by then.
import { readFileSync } from "node:fs";
import { cargoBuild } from "./cargo-build.mjs";
import { DEBUG_ONLY, ENGINE_DEBUG_ONLY, releaseEngineHookViolations, releaseEngineViolations, releaseShellViolations } from "./release-shell.mjs";

const program = (args) => {
  const path = cargoBuild(["-q", "-p", "shell", ...args]).bossylights;
  if (!path) throw new Error(`cargo built no bossylights program (${args.join(" ") || "debug"})`);
  return readFileSync(path, "latin1");
};

const engine = (args) => {
  const path = cargoBuild(["-q", "-p", "engine-server", ...args])["bossylights-engine"];
  if (!path) throw new Error(`cargo built no bossylights-engine program (${args.join(" ") || "debug"})`);
  return readFileSync(path, "latin1");
};

const violations = [
  ...releaseShellViolations(program(["--release"]), program([]), DEBUG_ONLY),
  ...releaseEngineHookViolations(engine(["--release"]), engine([]), ENGINE_DEBUG_ONLY),
  ...releaseEngineViolations(engine(["--release"]), readFileSync("crates/engine-slot/src/lib.rs", "utf8")),
];
for (const v of violations) console.error(`release shell: ${v}`);
console.log(`release programs: ${DEBUG_ONLY.length + ENGINE_DEBUG_ONLY.length} debug-only names, ${violations.length} violations`);
process.exit(violations.length ? 1 : 0);
