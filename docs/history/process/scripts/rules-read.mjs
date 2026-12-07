// The one action that reads for the rules table (#499): the rules of `AGENTS.md`, the rows of `docs/agents/rules.md`,
// the scripts of `package.json` and the files that git holds. `check-rules.mjs` and `print-proof.mjs` use it.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { AGENTS, RULES, bullets, ruleRows } from "./rules.mjs";

// { rules, rows, files, scripts }
export function readRules() {
  const git = spawnSync("git", ["ls-files"], { encoding: "utf8", maxBuffer: 64 << 20 });
  if (git.error) throw git.error;
  return {
    rules: bullets(readFileSync(AGENTS, "utf8")),
    rows: ruleRows(readFileSync(RULES, "utf8")),
    files: git.stdout.split("\n").filter(Boolean),
    scripts: JSON.parse(readFileSync("package.json", "utf8")).scripts,
  };
}
