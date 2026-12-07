// Writes the owner's trial of a row on the real light into `proof/tried.json` (#499 part 4):
// `npm run tried -- <row id> <commit> "<the owner's words>"`. commit: the commit that the owner ran. The hash of
// the entry is of the test files of the row at that commit: the command reads them in a worktree of its own,
// which it removes. Run it on a new branch from `origin/main`: the file there holds each entry of today. The
// words are a `verified_human` answer, letter for letter. The file goes alone into its pull request.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { LIST, lightWords, rows } from "./proof.mjs";
import { read } from "./proof-read.mjs";
import { TRIED, noTest, readTried, refusals, withEntry } from "./tried.mjs";

// The stdout of a git command, or null when git refuses it.
function git(...args) {
  const run = spawnSync("git", args, { encoding: "utf8" });
  if (run.error) throw run.error;
  return run.status === 0 ? run.stdout.trim() : null;
}

// The test files and the hash of a row at a commit: { files, hash }, or { problem } when the scripts of today
// cannot read the tests of that commit. The scripts of this checkout read a worktree of the commit, with the
// packages of this checkout.
function rowAt(id, sha) {
  const folder = mkdtempSync(join(tmpdir(), "tried-"));
  const tree = join(folder, "tree");
  try {
    if (git("worktree", "add", "--detach", tree, sha) === null) return { problem: `git made no worktree of ${sha.slice(0, 8)}` };
    symlinkSync(resolve("node_modules"), join(tree, "node_modules"));
    const run = spawnSync(process.execPath, [fileURLToPath(new URL("./tried-row.mjs", import.meta.url)), id], { cwd: tree, encoding: "utf8" });
    if (run.error) throw run.error;
    const error = run.stderr.split("\n").find((line) => line.startsWith("Error: ")) ?? run.stderr.trim();
    if (run.status !== 0) return { problem: `the scripts of today cannot read the tests of ${sha.slice(0, 8)}. ${error}` };
    try {
      return JSON.parse(run.stdout);
    } catch {
      return { problem: `the scripts of today gave no test files for ${sha.slice(0, 8)}: their output is no JSON` };
    }
  } finally {
    git("worktree", "remove", "--force", tree);
    rmSync(folder, { recursive: true, force: true });
  }
}

function stop(lines, code = 1) {
  for (const line of lines) console.error(`tried: ${line}`);
  process.exitCode = code;
}

const [id, commit, words, ...more] = process.argv.slice(2);
if (!id || !commit || words === undefined || more.length > 0) {
  console.error('usage: npm run tried -- <row id> <the commit that the owner ran> "<the owner\'s words>"');
  process.exitCode = 2;
} else {
  const list = rows(readFileSync(LIST, "utf8"));
  const { entries, problems } = readTried(existsSync(TRIED) ? readFileSync(TRIED, "utf8") : null, list);
  const refused = refusals(id, list, words, problems);
  const sha = git("rev-parse", "-q", "--verify", `${commit}^{commit}`);
  if (refused.length > 0) stop(refused);
  else if (sha === null) stop([`${commit} is no commit of this repository`]);
  else {
    const { files, hash, problem } = rowAt(id, sha);
    const none = problem ? [problem] : noTest(id, files, sha);
    if (none.length > 0) stop(none);
    else {
      mkdirSync(dirname(TRIED), { recursive: true });
      writeFileSync(TRIED, withEntry(entries, list, id, { date: new Date().toISOString().slice(0, 10), sha, hash, words }));
      // The cell of the page for this checkout: a test file of the row that changed after the commit makes the trial stale at once.
      console.log(`${id}: ${lightWords(read().light[id])}`);
    }
  }
}
