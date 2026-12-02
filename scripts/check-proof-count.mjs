// Fails when the scan of the scenario files and cargo do not name the same tests (#499): a test that the scan
// does not find has no row in the proof table. It needs the build of `cargo test --workspace`, so it runs after it.
import { spawnSync } from "node:child_process";
import { countProblems, listedTests } from "./proof.mjs";
import { SCENARIOS, scenarioTests } from "./proof-read.mjs";

const run = spawnSync("cargo", ["test", "--workspace", "--test", "scenarios", "--", "--list"], { encoding: "utf8", maxBuffer: 64 << 20 });
if (run.error) throw run.error;
if (run.status !== 0) {
  console.error(run.stderr);
  process.exit(1);
}
const found = countProblems(SCENARIOS, scenarioTests(), listedTests(run.stdout));
for (const problem of found) console.error(`proof: ${problem}`);
process.exit(found.length === 0 ? 0 : 1);
