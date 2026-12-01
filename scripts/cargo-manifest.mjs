// Read Cargo's TOML with the Python standard library. The PR workflow runs without npm packages.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

export function cargoManifest(path) {
  const read = 'import json, sys, tomllib; print(json.dumps(tomllib.loads(sys.stdin.read()), default=str))';
  return JSON.parse(execFileSync("python3", ["-c", read], { input: readFileSync(path), encoding: "utf8" }));
}
