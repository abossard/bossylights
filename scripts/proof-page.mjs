// Writes the page of the proof (#499) into a folder: `README.md` with the two tables, and `proof.json` with their
// data. CI gives the run in the environment: `PROOF_OF` (what the commit is: "`main`", or the merge commit of a pull
// request), `PROOF_SHA`, `PROOF_RESULT` (the result of the job `test`) and `PROOF_RUN` (the link of the run).
// With none of them, the page says that it is from a local tree.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { data, page, table } from "./proof.mjs";
import { read } from "./proof-read.mjs";
import { rulesTable } from "./rules.mjs";
import { readRules } from "./rules-read.mjs";

const folder = process.argv[2];
if (!folder) {
  console.error("usage: node scripts/proof-page.mjs <folder>");
  process.exitCode = 2;
} else {
  const { PROOF_OF: of = "", PROOF_SHA: sha = "", PROOF_RESULT: result = "", PROOF_RUN: url = "" } = process.env;
  const run = { of, sha, result, url };
  const { list, sources } = read();
  const tests = sources.flatMap((source) => source.tests);
  const { rules, rows } = readRules();
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "README.md"), page(table(list, tests), rulesTable(rules, rows), run));
  writeFileSync(join(folder, "proof.json"), `${JSON.stringify(data(list, tests, rules, rows, run), null, 2)}\n`);
}
