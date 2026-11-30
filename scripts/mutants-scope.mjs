// The changed-file calculation for the pull request mutants job.
import { execFileSync } from "node:child_process";
import { appendFileSync, writeFileSync } from "node:fs";
import { CRATES } from "./layers.mjs";
import { mutantsPlan } from "./verify.mjs";

const [fork, head, diff, output] = process.argv.slice(2);
if (!fork || !head || !diff || !output) {
  console.error("usage: mutants-scope.mjs <fork> <head> <diff-file> <github-output>");
  process.exit(2);
}

const git = (args) =>
  execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const files = git(["diff", "--name-only", "-z", fork, head]).split("\0").filter(Boolean);
const crates = Object.keys(CRATES).map((name) => ({
  name,
  dir: name === "shell" ? name : `crates/${name}`,
}));
const plan = mutantsPlan(files, crates);

writeFileSync(diff, git(["diff", fork, head]));
appendFileSync(
  output,
  `rust=${plan.rust ? "true" : "false"}\npackages=${plan.packages.join(",")}\n`,
);
