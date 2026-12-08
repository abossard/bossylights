// The mutation check of a pull request, before the push: the same check as .github/workflows/mutants-diff.yml,
// on the working tree against the merge base with origin/main (docs/testing.md, "Oracles, mutants and agents").
// cargo mutants runs --in-place, so this script runs it on copies: the working tree in target/mutants-local/head,
// the merge base in target/mutants-local/base. The repository files never change.
// Then the pure UI layers with StrykerJS (scripts/mutants-ui.mjs). MUTANTS_PACKAGES=engine-core,ui limits the run.
// Writes target/mutants-local/survivors.json: each missed mutant, for the kill-mutants workflow.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const OUT = join(ROOT, "target/mutants-local");
const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 28 });

/** A copy of `files` (paths from the root) in `dir`. */
function copy(files, dir) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const tar = spawnSync("sh", ["-c", `tar -cf - --null -T - | tar -xf - -C "${dir}"`], { cwd: ROOT, input: files.join("\0") });
  if (tar.status !== 0) throw new Error(`copy to ${dir} failed: ${tar.stderr}`);
}

const base = git("merge-base", process.argv[2] ?? "origin/main", "HEAD").trim();
const untracked = git("ls-files", "-z", "--others", "--exclude-standard").split("\0").filter(Boolean);
const changed = [...git("diff", "--no-renames", "--name-only", "-z", base).split("\0").filter(Boolean), ...untracked];
// The diff of the working tree, with each untracked file as a new file.
const diff = [git("diff", "--no-renames", base), ...untracked.map((file) => spawnSync("git", ["diff", "--no-index", "/dev/null", file], { cwd: ROOT, encoding: "utf8" }).stdout)].join("");

mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, "files"), changed.join("\0"));
writeFileSync(join(OUT, "slice.diff"), diff);
const head = join(OUT, "head");
copy(git("ls-files", "-z", "--cached", "--others", "--exclude-standard").split("\0").filter((file) => file && existsSync(join(ROOT, file))), head);
const baseDir = join(OUT, "base");
rmSync(baseDir, { recursive: true, force: true });
mkdirSync(baseDir, { recursive: true });
execFileSync("sh", ["-c", `git archive ${base} | tar -xf - -C "${baseDir}"`], { cwd: ROOT });

const env = { ...process.env, CARGO_TARGET_DIR: join(OUT, "target") };
const packages = execFileSync("node", [join(ROOT, "scripts/mutants-pr.mjs"), "packages", join(OUT, "files")], { cwd: head, env, encoding: "utf8" }).split("\n").filter(Boolean);
const only = process.env.MUTANTS_PACKAGES?.split(",").filter(Boolean);
const survivors = [];
const verdicts = [];
for (const name of packages.filter((p) => !only || only.includes(p))) {
  const out = join(OUT, "out", name);
  rmSync(out, { recursive: true, force: true });
  const check = spawnSync("node", [join(ROOT, "scripts/mutants-pr.mjs"), "check", join(OUT, "files"), name, join(OUT, "slice.diff"), baseDir, out, "local"], { cwd: head, env, stdio: "inherit" });
  verdicts.push({ package: name, ok: check.status === 0 });
  for (const run of ["diff", "head"]) {
    const outcomes = join(out, run, "mutants.out", "outcomes.json");
    if (!existsSync(outcomes)) continue;
    for (const row of JSON.parse(readFileSync(outcomes, "utf8")).outcomes) {
      const mutant = row.scenario?.Mutant;
      if (row.summary === "MissedMutant" && mutant) survivors.push({ package: name, file: mutant.file, line: mutant.span.start.line, name: mutant.name });
    }
  }
}
// The pure UI layers: StrykerJS on the changed lines (scripts/mutants-ui.mjs).
if (!only || only.includes("ui")) {
  const ui = spawnSync("node", [join(ROOT, "scripts/mutants-ui.mjs"), base], { cwd: ROOT, stdio: "inherit" });
  verdicts.push({ package: "ui", ok: ui.status === 0 });
  const file = join(OUT, "ui", "survivors.json");
  if (existsSync(file)) survivors.push(...JSON.parse(readFileSync(file, "utf8")).survivors);
}
writeFileSync(join(OUT, "survivors.json"), JSON.stringify({ base, verdicts, survivors }, null, 2));
console.log(`mutants:diff: ${verdicts.filter((v) => v.ok).length} of ${verdicts.length} packages pass, ${survivors.length} survivors in ${join(OUT, "survivors.json")}`);
process.exit(verdicts.every((v) => v.ok) ? 0 : 1);
