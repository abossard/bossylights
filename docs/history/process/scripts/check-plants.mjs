// The check of the plants of the proof table (#499 part 3). It fails when a plant does not apply to the tree.
// It fails when an output kind of the engine has no plant, or a file of `proof/plants/` is the plant of no kind.
// A patch does not apply when its adapter file changed: correct the patch in the same pull request.
// A patch does not apply when the tree still holds the plant.
// Not checked here: that the planted adapter builds, and that the plant is in each send path.
// The plant run of the night stops on a plant that does not build or that turns no test red.
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { KINDS, PLANTS, kinds, plantProblems } from "./plants.mjs";

const files = readdirSync(PLANTS).sort();
const refused = files.flatMap((file) => {
  const run = spawnSync("git", ["apply", "--check", `${PLANTS}/${file}`], { encoding: "utf8" });
  if (run.error) throw run.error;
  return run.status === 0 ? [] : [`${PLANTS}/${file} does not apply: ${run.stderr.trim()}`];
});
const found = [...refused, ...plantProblems(kinds(readFileSync(KINDS, "utf8")), files)];
for (const problem of found) console.error(`plants: ${problem}`);
// Not `process.exit`: it can end the process before each line is in a pipe.
process.exitCode = found.length === 0 ? 0 : 1;
