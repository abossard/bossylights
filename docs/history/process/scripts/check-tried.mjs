// Fails when `proof/tried.json` holds an entry that is not whole or that names no row of the list, and when a
// commit changes the file together with another file (#499 part 4). The file holds the owner's own words: an
// entry is alone in its pull request. The check compares commits, not the working tree.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { LIST, rows } from "./proof.mjs";
import { TRIED, alone, baseOf, readTried } from "./tried.mjs";

// The stdout of a git command, or null when git refuses it.
function git(...args) {
  const run = spawnSync("git", args, { encoding: "utf8" });
  if (run.error) throw run.error;
  return run.status === 0 ? run.stdout.trim() : null;
}

const { problems } = readTried(existsSync(TRIED) ? readFileSync(TRIED, "utf8") : null, rows(readFileSync(LIST, "utf8")));
const { base, problem } = baseOf({ head: git("rev-parse", "HEAD"), mergeBase: git("merge-base", "HEAD", "origin/main"), parent: git("rev-parse", "-q", "--verify", "HEAD^1") });
const changed = base ? git("diff", "--name-only", "--no-renames", base, "HEAD") : null;
const found = [...problems, ...(problem ? [problem] : changed === null ? [`git gives no files between ${base} and HEAD`] : alone(changed.split("\n").filter(Boolean)))];
for (const line of found) console.error(`tried: ${line}`);
// Not `process.exit`: it can end the process before each line is in a pipe.
process.exitCode = found.length === 0 ? 0 : 1;
