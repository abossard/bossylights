// Writes the page of the proof (#499) into a folder: `README.md` with the two tables and the pictures of the app
// tests, and `proof.json` with their data. CI gives the run in the environment: `PROOF_OF` (what the commit is:
// "`main`", or the merge commit of a pull request), `PROOF_SHA`, `PROOF_RESULT` (the result of the job `test`) and
// `PROOF_RUN` (the link of the run). With none of them, the page says that it is from a local tree.
// `PROOF_BROUGHT` is `success` when CI brought the results files of the app tests into `test-results`.
// A run that did not pass, or that did not bring them, keeps the pictures of the `proof.json` that the folder holds.
// The texts of the app tests go into `evidence/` of the folder. A page that keeps older pictures keeps their texts.
// `seen-red.json` of the folder is what the last plant run saw (`plants-run.mjs`): the cells say which tests it proved.
// `proof/tried.json` of the tree holds the owner's trials on the real light (`tried.mjs`).
// Exit code 1: the run passed, brought its results, and an app test has no result. Or the results name a text that
// is not in `test-results`. The page is written before that.
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { appTests, copies, data, namesThisRun, onPage, page, pictureProblems, pictures, picturesBefore, picturesTable, plantsLine, seenBefore, table } from "./proof.mjs";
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
  const { list, sources, light } = read();
  const tests = sources.flatMap((source) => source.tests);
  const { rules, rows } = readRules();
  const json = join(folder, "proof.json");
  const ran = appTests(tests, readResults());
  const placed = onPage(ran);
  const saved = pictures(run, placed, picturesBefore(existsSync(json) ? readFileSync(json, "utf8") : null), brought);
  const texts = join(folder, "evidence");
  const lost = [];
  if (namesThisRun(run, placed, brought)) {
    rmSync(texts, { recursive: true, force: true });
    mkdirSync(texts, { recursive: true });
    for (const { from, to } of copies(ran, placed)) {
      if (existsSync(from)) copyFileSync(from, join(folder, to));
      else lost.push(`${from}: the results name this text, and it is not there`);
    }
  } else {
    mkdirSync(folder, { recursive: true });
  }
  const held = (saved?.tests ?? []).flatMap((test) => test.evidence ?? []).filter((place) => existsSync(join(folder, place)));
  const shown = Object.fromEntries(held.map((place) => [place, readFileSync(join(folder, place), "utf8")]));
  const plants = join(folder, "seen-red.json");
  const seen = seenBefore(existsSync(plants) ? readFileSync(plants, "utf8") : null);
  writeFileSync(join(folder, "README.md"), page(table(list, tests, seen, light), rulesTable(rules, rows), run, picturesTable(saved, tests, shown), plantsLine(seen, tests)));
  writeFileSync(json, `${JSON.stringify(data(list, tests, rules, rows, run, saved, seen, light), null, 2)}\n`);
  const found = [...pictureProblems(run, ran, brought), ...lost].map((problem) => `proof: ${problem}`);
  for (const line of found) console.error(line);
  if (found.length > 0) process.exitCode = 1;
}
