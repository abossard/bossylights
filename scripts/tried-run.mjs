// Writes the owner's trial of a row on the real light into `proof/tried.json` (#499 part 4):
// `npm run tried -- <row id> "<the owner's words>"`. Run it in a checkout at the commit that the owner ran: the
// entry names `HEAD`, and its hash is of the test files of the row at that commit. The words are a
// `verified_human` answer, letter for letter. The file goes alone into its pull request.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { lightWords } from "./proof.mjs";
import { read } from "./proof-read.mjs";
import { TRIED, readTried, refusals, rowFiles, rowHash, withEntry } from "./tried.mjs";

function git(...args) {
  const run = spawnSync("git", args, { encoding: "utf8" });
  if (run.error) throw run.error;
  if (run.status !== 0) throw new Error(`git ${args.join(" ")}: ${run.stderr.trim()}`);
  return run.stdout;
}

const [id, words, ...more] = process.argv.slice(2);
if (!id || words === undefined || more.length > 0) {
  console.error('usage: npm run tried -- <row id> "<the owner\'s words>"');
  process.exitCode = 2;
} else {
  const { list, sources } = read();
  const tests = sources.flatMap((source) => source.tests);
  const files = rowFiles(id, tests);
  const { entries, problems } = readTried(existsSync(TRIED) ? readFileSync(TRIED, "utf8") : null, list);
  // The paths of the lines of `git status --porcelain`: two signs of state, a space, the path.
  const dirty = files.length > 0 ? git("status", "--porcelain", "--", ...files).split("\n").filter(Boolean).map((line) => line.slice(3)) : [];
  const found = [...problems, ...refusals(id, list, files, words, dirty)];
  if (found.length > 0) {
    for (const line of found) console.error(`tried: ${line}`);
    process.exitCode = 1;
  } else {
    const texts = Object.fromEntries(files.map((path) => [path, readFileSync(path, "utf8")]));
    const sha = git("rev-parse", "HEAD").trim();
    const entry = { date: new Date().toISOString().slice(0, 10), sha, hash: rowHash(files, texts), words };
    mkdirSync(dirname(TRIED), { recursive: true });
    writeFileSync(TRIED, withEntry(entries, list, id, entry));
    console.log(`${id}: ${lightWords({ state: "tried", date: entry.date, sha, words })}`);
  }
}
