import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { relativeLinks } from "./skills.mjs";

const cwd = fileURLToPath(new URL("../../", import.meta.url));
const tracked = execFileSync("git", [
  "ls-files", "-z", "--", ":(glob)docs/agents/*.md", ":(glob)**/brief.md", ":(glob)**/*-brief.md",
], { cwd, encoding: "utf8" }).split("\0").filter(Boolean);

for (const doc of tracked) {
  const refs = relativeLinks(readFileSync(join(cwd, doc), "utf8"));
  for (const ref of new Set(refs)) {
    test(`crew docs: ${doc} links to ${ref}`, () => {
      assert.ok(existsSync(join(cwd, dirname(doc), ref)), `${doc}: the link ${ref} finds no file`);
    });
  }
}

for (const [path, ignored] of [
  ["target/debug/probe", true],
  ["crates/engine/target/debug/probe", true],
  ["docs/agents/target.txt", false],
]) {
  test(`git ignore: ${path} is ${ignored ? "ignored" : "not ignored"}`, () => {
    const result = spawnSync("git", ["check-ignore", "--no-index", "-q", "--", path], { cwd, encoding: "utf8" });
    assert.equal(result.status, ignored ? 0 : 1, result.error?.message ?? result.stderr);
  });
}
