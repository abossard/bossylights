// Fails when a rule of `AGENTS.md` has no row in `docs/agents/rules.md`, when a row is no rule, and when a row names
// a check that is not in git or that no suite of `npm test` runs (#499).
import { ruleProblems } from "./rules.mjs";
import { readRules } from "./rules-read.mjs";

const { rules, rows, files, scripts } = readRules();
const found = ruleProblems(rules, rows, files, scripts);
for (const problem of found) console.error(`rules: ${problem}`);
// Not `process.exit`: it can end the process before each line is in a pipe.
process.exitCode = found.length === 0 ? 0 : 1;
