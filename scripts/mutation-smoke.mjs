// Run the actual PR check on small dependency-free Cargo revisions. The CI job supplies LLVM tools and cargo-mutants.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const gate = join(import.meta.dirname, "mutants-pr.mjs");
const toolchain = execFileSync("rustup", ["show", "active-toolchain"], { cwd: import.meta.dirname, encoding: "utf8" }).split(/\s+/)[0];
const env = { ...process.env, RUSTUP_TOOLCHAIN: toolchain, CARGO_NET_OFFLINE: "true", GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
delete env.CARGO_TARGET_DIR;
const root = realpathSync(mkdtempSync(join(tmpdir(), "bossylights-mutants-smoke-")));
const head = join(root, "head");
const base = join(root, "base");
const source = "crates/lamp/src/lib.rs";
const strong = `pub struct Lamp(bool);

pub fn lamp(on: bool) -> Lamp {
    Lamp(on)
}

pub fn dark(lamp: &Lamp) -> bool {
    !lamp.0
}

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

// Compare scopes and real outcomes as well as process status. A tool error must never satisfy a red case.
function check(label, fork, text, status, expected) {
  git(base, "switch", "--quiet", "--detach", fork);
  writeFileSync(join(head, source), text);
  const out = join(root, label);
  const files = join(root, "changed");
  const diff = join(root, "slice.diff");
  writeFileSync(files, git(head, "diff", "--no-renames", "--name-only", "-z", fork));
  writeFileSync(diff, git(head, "diff", "--no-renames", fork));
  const run = spawnSync(process.execPath, [gate, "check", files, "lamp", diff, base, out, label], { cwd: head, env, encoding: "utf8" });
  assert.equal(run.status, status, run.stdout + run.stderr);
  for (const [scope, counts] of Object.entries(expected)) {
    const result = json(join(out, scope, "mutants.out", "outcomes.json"));
    assert.deepEqual([result.caught, result.missed, result.unviable, result.timeout], counts, label + " " + scope);
  }
  const panel = json(join(out, "panel.json"));
  assert.equal(panel.package, "lamp");
  assert.equal(panel.selected.length, expected.head[0] + expected.head[1] + expected.head[2]);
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
  git(head, "add", "Cargo.toml", "Cargo.lock", "crates");
  git(head, "commit", "--quiet", "-m", "Check both lamp states");
  const original = git(head, "rev-parse", "HEAD").trim();
  git(head, "worktree", "add", "--quiet", "--detach", base, original);

  // dark has three viable mutations. Constant true survives when the only remaining lamp is off.
  check("new-miss", original, weak, 1, { head: [2, 1, 1, 0], base: [1, 0, 0, 0] });
  git(head, "commit", "--quiet", "-am", "Check only the off state");
  const previouslyWeak = git(head, "rev-parse", "HEAD").trim();
  check("inherited-miss", previouslyWeak, weak.replace("checks_lamp", "checks_off"), 0, { head: [2, 1, 1, 0], base: [0, 1, 0, 0] });

  // Lamp lacks Default. The direct return-value mutation cannot compile; its callers still exercise dark.
  check("unviable-diff", original, strong.replace("    Lamp(on)", "    return Lamp(on);"), 0, { diff: [0, 0, 1, 0], head: [3, 0, 0, 0] });
} finally {
  rmSync(root, { recursive: true, force: true });
}
