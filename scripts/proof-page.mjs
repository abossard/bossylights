// Writes the page of the proof (#499) into a folder: `README.md` with the two tables and the pictures of the app
// tests, and `proof.json` with their data. CI gives the run in the environment: `PROOF_OF` (what the commit is:
// "`main`", or the merge commit of a pull request), `PROOF_SHA`, `PROOF_RESULT` (the result of the job `test`) and
// `PROOF_RUN` (the link of the run). With none of them, the page says that it is from a local tree.
// `PROOF_BROUGHT` is `success` when CI brought the results files of the app tests into `test-results`.
// A run that did not pass, or that did not bring them, keeps the pictures of the `proof.json` that the folder holds.
// Exit code 1: the run passed, brought its results, and an app test has no result. The page is written before that.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { appTests, data, page, pictureProblems, pictures, picturesBefore, picturesTable, table } from "./proof.mjs";
import { read, readResults } from "./proof-read.mjs";
import { rulesTable } from "./rules.mjs";
import { readRules } from "./rules-read.mjs";

const folder = process.argv[2];
if (!folder) {
  console.error("usage: node scripts/proof-page.mjs <folder>");
  process.exitCode = 2;
} else {
  const { PROOF_OF: of = "", PROOF_SHA: sha = "", PROOF_RESULT: result = "", PROOF_RUN: url = "" } = process.env;
  const brought = process.env.PROOF_BROUGHT === "success";
  const run = { of, sha, result, url };
  const { list, sources } = read();
  const tests = sources.flatMap((source) => source.tests);
  const { rules, rows } = readRules();
  const json = join(folder, "proof.json");
  const ran = appTests(tests, readResults());
  const saved = pictures(run, ran, picturesBefore(existsSync(json) ? readFileSync(json, "utf8") : null), brought);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "README.md"), page(table(list, tests), rulesTable(rules, rows), run, picturesTable(saved, tests)));
  writeFileSync(json, `${JSON.stringify(data(list, tests, rules, rows, run, saved), null, 2)}\n`);
  const found = pictureProblems(run, ran, brought).map((problem) => `proof: ${problem}`);
  for (const line of found) console.error(line);
  if (found.length > 0) process.exitCode = 1;
}
