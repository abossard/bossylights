import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Each Rust file under `dir`. A `target` folder has no source. */
export const rustFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "target" ? [] : rustFiles(path);
    return entry.name.endsWith(".rs") ? [path] : [];
  });

/** The names of the test functions in a Rust source: each `fn` after a `#[test]` or `#[tokio::test]` attribute and the attributes below it. */
export const testNames = (source: string): string[] =>
  [...source.matchAll(/#\[(?:tokio::)?test\b[^\]]*\](?:\s*#\[[^\]]*\])*\s*(?:pub\s+)?(?:async\s+)?fn\s+(\w+)/g)].map((found) => found[1]);

/**
 * The cargo arguments of the module test target that compiles a file under `crates/<crate>/tests/`: the crate, its feature `test-support` if it has one,
 * and the target. The target is the first name after `tests/`, as cargo finds it. `undefined` for a file outside a folder `tests/` of a crate.
 */
export const targetArgs = (file: string): string[] | undefined => {
  const found = file.match(/^crates\/([\w-]+)\/tests\/([\w-]+)/);
  if (!found) return undefined;
  const [, crate, target] = found;
  const features = /^test-support\s*=/m.test(readFileSync(join("crates", crate, "Cargo.toml"), "utf8")) ? ["--features", "test-support"] : [];
  return ["-p", crate, ...features, "--test", target];
};

/** The cargo arguments of the module test target that has a test function with `part` in its name. `undefined` when no module test has it. */
export const moduleTestArgs = (part: string): string[] | undefined => {
  const file = rustFiles("crates").find((path) => targetArgs(path) && testNames(readFileSync(path, "utf8")).some((name) => name.includes(part)));
  return file ? targetArgs(file) : undefined;
};
