// Which paths a crate's tracked Rust sources read outside its own directory.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { readsOf } from "./mutants-common.mjs";

export function crateReads(root) {
  const paths = execFileSync("git", ["ls-files", "-z", "--", "*.rs", "Cargo.toml", "*/Cargo.toml"], { cwd: root, encoding: "utf8" }).split("\0");
  const dirs = paths.filter((path) => basename(path) === "Cargo.toml")
    .map((path) => path === "Cargo.toml" ? "" : dirname(path))
    .sort((a, b) => b.length - a.length);
  const sources = new Map(dirs.map((dir) => [dir, []]));
  for (const path of paths.filter((p) => p.endsWith(".rs"))) {
    const dir = dirs.find((candidate) => candidate === "" || path.startsWith(`${candidate}/`));
    if (dir !== undefined) sources.get(dir).push({ path, text: readFileSync(join(root, path), "utf8") });
  }
  return new Map([...sources].map(([dir, files]) => [dir, readsOf(dir, files)]));
}
