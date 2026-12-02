// Fails when the scan of the scenario files and cargo do not name the same tests (#499): a test that the scan
// does not find has no row in the proof table. It needs the build of `cargo test --workspace`, so it runs after it.
import { spawnSync } from "node:child_process";
import { countProblems, listedTests } from "./proof.mjs";
import { SCENARIOS, scenarioTests } from "./proof-read.mjs";

const run = spawnSync("cargo", ["test", "--workspace", "--test", "scenarios", "--", "--list"], { encoding: "utf8", maxBuffer: 64 << 20 });
if (run.error) throw run.error;
const found = run.status === 0 ? countProblems(SCENARIOS, scenarioTests(), listedTests(run.stdout)).map((problem) => `proof: ${problem}`) : [run.stderr];
for (const line of found) console.error(line);
// Not `process.exit`: it can end the process before each line is in a pipe.
process.exitCode = found.length === 0 ? 0 : 1;
