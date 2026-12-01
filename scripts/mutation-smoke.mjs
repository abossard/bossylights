// Run the actual PR check on small dependency-free Cargo revisions. The CI job supplies LLVM tools and cargo-mutants.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const gate = join(import.meta.dirname, "mutants-pr.mjs");
const toolchain = execFileSync("rustup", ["show", "active-toolchain"], { cwd: import.meta.dirname, encoding: "utf8" }).split(/\s+/)[0];
const env = { ...process.env, RUSTUP_TOOLCHAIN: toolchain, CARGO_NET_OFFLINE: "true", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
delete env.CARGO_TARGET_DIR;
const root = realpathSync(mkdtempSync(join(tmpdir(), "bossylights-mutants-smoke-")));
const head = join(root, "head");
const base = join(root, "base");
const source = "crates/lamp/src/lib.rs";
const product = `pub struct Lamp(bool);

pub fn lamp(on: bool) -> Lamp {
    Lamp(on)
}

pub fn dark(lamp: &Lamp) -> bool {
    !lamp.0
}

#[derive(Default)]
pub struct Look {
    pub level: u8,
    pub on: bool,
}

// No test reaches it. cargo-mutants 27.1.0 still runs its StructField mutant in every exact run of this file.
pub fn bright() -> Look {
    Look { level: 255, ..Look::default() }
}
`;
const strong = product + `
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checks_lamp() {
        assert!(dark(&lamp(false)));
        assert!(!dark(&lamp(true)));
    }
}
`;
const weak = strong.replace("        assert!(!dark(&lamp(true)));\n", "");
const git = (cwd, ...args) => execFileSync("git", args, { cwd, env, encoding: "utf8" });
const json = (path) => JSON.parse(readFileSync(path, "utf8"));

// Commit each head so git inventories added and deleted test files as it does on a PR runner.
function commit(message, edits) {
  for (const [file, body] of Object.entries(edits)) {
    const path = join(head, file);
    if (body === null) rmSync(path);
    else {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, body);
    }
  }
  git(head, "add", "-A", "--", "Cargo.toml", "Cargo.lock", "crates");
  git(head, "commit", "--quiet", "-m", message);
  return git(head, "rev-parse", "HEAD").trim();
}

// The empty-panel case has no mutation run. Verify its reason and both revisions' measured reach.
function check(label, fork, status, expected, reached) {
  git(base, "switch", "--quiet", "--detach", fork);
  const out = join(root, label);
  const files = join(root, "changed");
  const diff = join(root, "slice.diff");
  writeFileSync(files, git(head, "diff", "--no-renames", "--name-only", "-z", fork, "HEAD"));
  writeFileSync(diff, git(head, "diff", "--no-renames", fork, "HEAD"));
  const run = spawnSync(process.execPath, [gate, "check", files, "lamp", diff, base, out, label], { cwd: head, env, encoding: "utf8" });
  const log = run.stdout + run.stderr;
  assert.equal(run.status, status, label + "\n" + log);
  if (status) assert.match(log, expected.head ? /1 mutant\(s\) missed/ : /no covered mutation available/, label);
  for (const [scope, counts] of Object.entries(expected)) {
    const result = json(join(out, scope, "selected.json"));
    assert.deepEqual([result.caught, result.missed, result.unviable, result.timeout], counts, label + " " + scope);
    // The exact runs also ran bright's unselected StructField mutant, and it did not count.
    const ran = json(join(out, scope, "mutants.out", "outcomes.json")).outcomes.filter((row) => row.scenario?.Mutant);
    const spilled = ran.filter((row) => row.scenario.Mutant.genre === "StructField").length;
    assert.equal(spilled, scope === "diff" ? 0 : 1, label + " " + scope + " StructField spill");
  }
  for (const [revision, hasReach] of Object.entries(reached)) {
    assert.equal(json(join(out, revision + "-regions.json")).length > 0, hasReach, label + " " + revision + " reach");
  }
  const panel = json(join(out, "panel.json"));
  assert.equal(panel.package, "lamp");
  const counts = expected.head ?? [0, 0, 0, 0];
  assert.equal(panel.selected.length, counts[0] + counts[1] + counts[2]);
  assert.equal(panel.eligible, panel.selected.length);
  console.log(`${label}: exit ${status}, ${panel.selected.length} covered mutations`);
}

try {
  mkdirSync(join(head, "crates/lamp/src"), { recursive: true });
  writeFileSync(join(head, "Cargo.toml"), '[workspace]\nresolver = "2"\nmembers = ["crates/lamp"]\n');
  writeFileSync(join(head, "crates/lamp/Cargo.toml"), '[package]\nname = "lamp"\nversion = "0.1.0"\nedition = "2021"\n');
  writeFileSync(join(head, source), strong);
  execFileSync("cargo", ["generate-lockfile", "--offline"], { cwd: head, env });
  git(head, "init", "--quiet");
  git(head, "config", "user.name", "Mutation smoke test");
  git(head, "config", "user.email", "smoke@example.invalid");
  const original = commit("Check both lamp states", {});
  git(head, "worktree", "add", "--quiet", "--detach", base, original);

  // dark has three viable mutations. Constant true survives when the only remaining lamp is off.
  const previouslyWeak = commit("Check only the off state", { [source]: weak });
  const missed = [2, 1, 1, 0];
  const both = { head: true, base: true };
  check("new-miss", original, 1, { head: missed, base: [1, 0, 0, 0] }, both);
  commit("Rename the off test", { [source]: weak.replace("checks_lamp", "checks_off") });
  check("inherited-miss", previouslyWeak, 0, { head: missed, base: [0, 1, 0, 0] }, both);

  const on = "crates/lamp/tests/on.rs";
  const integrationTest = (name, assertion) => `use lamp::{dark, lamp};\n#[test]\nfn ${name}() { ${assertion} }\n`;
  const integration = commit("Test both states in separate integration targets", {
    [source]: product,
    [on]: integrationTest("on", "assert!(!dark(&lamp(true)));"),
    "crates/lamp/tests/off.rs": integrationTest("off", "assert!(dark(&lamp(false)));"),
  });

  // Lamp lacks Default. The direct change is unviable, and only integration binaries can supply kills.
  commit("Spell out the return", { [source]: product.replace("    Lamp(on)", "    return Lamp(on);") });
  check("unviable-diff", integration, 0, { diff: [0, 0, 1, 0], head: [3, 0, 0, 0] }, both);

  git(head, "switch", "--quiet", "--detach", integration);
  commit("Add an empty integration test", { "crates/lamp/tests/noop.rs": "#[test]\nfn noop() {}\n" });
  check("added-noop", integration, 1, {}, { head: false, base: false });

  git(head, "switch", "--quiet", "--detach", integration);
  commit("Delete the on-state integration test", { [on]: null });
  check("deleted-test", integration, 1, { head: missed, base: [1, 0, 0, 0] }, { head: false, base: true });
} finally {
  rmSync(root, { recursive: true, force: true });
}
