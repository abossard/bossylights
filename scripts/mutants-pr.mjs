// PR mutation checks. The workflow puts the check command inside the runner's memory cap.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

import { cargoManifest } from "./cargo-manifest.mjs";
import { crateReads } from "./crate-reads.mjs";

const under = (file, dir) => dir === "" || file === dir || file.startsWith(`${dir}/`);

// Keep the changed inputs for each package, including files its Rust sources read outside their crate.
function packageInputs(paths, root = process.cwd()) {
  const files = readFileSync(paths, "utf8").split("\0").filter(Boolean);
  const reads = [...crateReads(root)];
  const candidates = files.map((file) => ({
    file,
    direct: file.endsWith(".rs") || file.split("/").includes("tests"),
    readers: reads.filter(([, paths]) => paths.some((path) => under(file, path))).map(([dir]) => dir),
  })).filter(({ direct, readers }) => direct || readers.length);
  const inputs = new Map();
  if (!candidates.length) return inputs;

  const metadata = JSON.parse(execFileSync("cargo", ["metadata", "--format-version=1", "--no-deps", "--locked"], { cwd: root, encoding: "utf8" }));
  const packages = metadata.packages.map(({ manifest_path, name }) => ({
    dir: relative(metadata.workspace_root, dirname(manifest_path)),
    name,
  })).sort((a, b) => b.dir.length - a.dir.length);
  const excluded = (cargoManifest(join(root, "Cargo.toml")).workspace?.exclude ?? [])
    .map((dir) => relative(root, resolve(root, dir)));
  for (const { file, direct, readers } of candidates) {
    const owners = new Set(packages.filter(({ dir }) => readers.includes(dir)).map(({ name }) => name));
    if (direct) {
      const owner = packages.find(({ dir }) => under(file, dir));
      const exclusion = excluded.find((dir) => under(file, dir));
      // Cargo can explicitly include a member inside an excluded directory.
      if (owner && (exclusion === undefined || under(owner.dir, exclusion))) owners.add(owner.name);
      if (file.endsWith(".rs") && !owners.size && exclusion === undefined) throw new Error(`no workspace package owns ${file}`);
    }
    for (const name of owners) {
      if (!inputs.has(name)) inputs.set(name, []);
      inputs.get(name).push(file);
    }
  }
  return inputs;
}

const [command, paths, name, diff, base, out, url] = process.argv.slice(2);
const inputs = packageInputs(paths);
if (command === "packages") {
  for (const owner of inputs.keys()) console.log(owner);
} else if (command === "check") {
  const files = inputs.get(name);
  if (!files) throw new Error(`no changed inputs for required package ${name}`);
  const { checkPackage } = await import("./mutation-run.mjs");
  await checkPackage({ head: process.cwd(), base, name, files, diff, out, url });
} else {
  throw new Error("expected packages or check");
}
