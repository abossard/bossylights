// Fresh LLVM reach for the tests affected by a PR. The caller measures base and head independently.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { cargoManifest } from "./cargo-manifest.mjs";
import { isProductFile, rustReach, testCode, testCodeAt } from "./test-reach.mjs";
import { readsOf } from "./mutants-common.mjs";

// files are present on this revision. Libtest names the tests declared in each one.
// A package's integration binaries link its production library, so their dep-info
// omits the library's Rust sources. Include them when a source has no inline test.
export function testGroups(targets, files, { wholePackage = false } = {}) {
  if (!files.length) return [];
  const all = () => targets.map((target) => ({ target, names: [] }));
  if (wholePackage) return all();
  const groups = new Map();
  for (const file of files) {
    const libraryInput = targets.some((t) => t.productTarget && (t.src === file || t.inputs.includes(file)));
    const product = file.endsWith(".rs") && (isProductFile(file) || (libraryInput && !file.split("/").includes("tests")));
    const inline = targets.some((t) => t.tests?.some((test) => test.source_path === file));
    if (product && !inline) return all();
    let matched = false;
    for (const target of targets) {
      const names = (target.tests ?? []).filter((t) => t.source_path === file).map((t) => t.name);
      const dependency = file === target.src || target.inputs.some((path) => file === path || file.startsWith(`${path}/`));
      if (!names.length && !dependency) continue;
      matched = true;
      if (!names.length) groups.set(target, null);
      else if (groups.get(target) !== null) groups.set(target, new Set([...(groups.get(target) ?? []), ...names]));
    }
    if (!matched) return all();
  }
  return [...groups].map(([target, names]) => ({ target, names: [...(names ?? [])] }));
}

const read = (program, args, options) => execFileSync(program, args, {
  encoding: "utf8", maxBuffer: 512 * 1024 * 1024, stdio: ["ignore", "pipe", "inherit"], ...options,
});
const jsonLines = (text) => text.trim().split("\n").filter(Boolean).map((line) => JSON.parse(line));

// rustc writes a separate make target for every input (modules and included test data)
// after the binary's rule. These paths are relative to the workspace.
function binaryInputs(root, artifact) {
  const paths = readFileSync(artifact.executable + ".d", "utf8").split("\n")
    .filter((line) => line.endsWith(":")).map((line) => relative(root, resolve(root, line.slice(0, -1).replaceAll("\\ ", " "))));
  const sources = paths.filter((path) => path.endsWith(".rs") && !path.startsWith("../"))
    .map((path) => ({ path, text: readFileSync(join(root, path), "utf8") }));
  const dir = relative(root, dirname(artifact.manifest_path));
  return [...paths, ...readsOf(dir, sources)];
}

// LLVM counts UTF-8 bytes. cargo-mutants counts Unicode scalar values, both one-based.
export function characterRegion(region, sourceLines) {
  const [, file, start, left, end, right] = region.match(/^(.*):(\d+):(\d+)-(\d+):(\d+)$/);
  const lines = sourceLines.get(file);
  const column = (line, byte) => {
    const prefix = Buffer.from(lines[Number(line) - 1]).subarray(0, Number(byte) - 1);
    return [...prefix.toString("utf8")].length + 1;
  };
  return `${file}:${start}:${column(start, left)}-${end}:${column(end, right)}`;
}

/** Product regions run by the affected tests of one package, as file:line:col-line:col.
 * out contains an instrumented target directory. Only profiles from this invocation count. */
export function coveredRegions(root, packageName, changedFiles, out, options) {
  root = realpathSync(root);
  const files = changedFiles.filter((file) => existsSync(join(root, file)));
  if (!files.length) return [];
  out = resolve(out);
  mkdirSync(out, { recursive: true });
  const work = mkdtempSync(join(out, "reach-"));
  const env = { ...process.env, CARGO_TARGET_DIR: join(out, "target"), LLVM_PROFILE_FILE: join(work, "build-%p-%m.profraw") };
  delete env.UPDATE_TS; // wire verifies the committed TypeScript on both revisions
  if (env.CARGO_ENCODED_RUSTFLAGS) env.CARGO_ENCODED_RUSTFLAGS += "\x1f-C\x1finstrument-coverage";
  else env.RUSTFLAGS = [env.RUSTFLAGS, "-C instrument-coverage"].filter(Boolean).join(" ");
  const cargo = read("cargo", ["test", "--locked", "--package", packageName, "--no-run", "--message-format=json-render-diagnostics"], { cwd: root, env });
  const artifacts = jsonLines(cargo).filter((entry) => entry.reason === "compiler-artifact" && entry.executable);
  const binaries = artifacts.filter((a) => a.profile.test);
  if (!binaries.length) throw new Error(`no test binaries for ${packageName}`);
  const manifest = cargoManifest(binaries[0].manifest_path);
  const targets = binaries.map((artifact) => {
    // Cargo metadata omits harness=false. The custom binary would execute its actual tests on --list.
    const custom = artifact.target.kind.some((kind) => {
      const sections = manifest[kind];
      const declarations = Array.isArray(sections) ? sections : [sections];
      return declarations.some((d) => d?.harness === false && (kind === "lib" || d.name === artifact.target.name));
    });
    const cwd = dirname(artifact.manifest_path);
    const src = relative(root, artifact.target.src_path);
    const tests = custom ? null : jsonLines(read(artifact.executable, ["--list", "-Z", "unstable-options", "--format", "json"], {
      cwd, env: { ...env, CARGO_MANIFEST_DIR: cwd, RUSTC_BOOTSTRAP: "1" }, // only libtest discovery needs the JSON output flag
    })).filter((entry) => entry.event === "discovered" && !entry.ignore)
      .map((entry) => ({ name: entry.name, source_path: relative(root, resolve(root, entry.source_path)) }));
    const productTarget = artifact.target.kind.some((kind) => kind === "lib" || kind === "bin");
    return { exe: artifact.executable, cwd, src, tests, productTarget, inputs: binaryInputs(root, artifact) };
  });

  const llvmRoot = read("rustc", ["--print", "sysroot"], { cwd: root }).trim();
  const host = read("rustc", ["-vV"], { cwd: root }).match(/^host: (.+)$/m)[1];
  const llvm = join(llvmRoot, "lib/rustlib", host, "bin");
  if (!existsSync(join(llvm, "llvm-cov"))) throw new Error("coverage needs rustup component add llvm-tools");
  const sources = read("git", ["ls-files", "-z", "--", "*.rs"], { cwd: root }).split("\0").filter(isProductFile);
  const sourceLines = new Map();
  const isTest = testCodeAt(Object.fromEntries(sources.map((path) => {
    const source = readFileSync(join(root, path), "utf8");
    sourceLines.set(path, source.split("\n"));
    return [path, testCode(path, source)];
  })));
  const programs = artifacts.filter((a) => !a.profile.test && a.target.kind.includes("bin")).flatMap((a) => ["-object", a.executable]);
  const regions = new Set();
  for (const { target, names } of testGroups(targets, files, options)) {
    const profiles = mkdtempSync(join(work, "test-"));
    const args = target.tests === null ? [] : ["--quiet", "--test-threads=1", "--exact", ...names];
    execFileSync(target.exe, args, { cwd: target.cwd, stdio: "inherit", env: {
      ...env, CARGO_MANIFEST_DIR: target.cwd, LLVM_PROFILE_FILE: join(profiles, "%p-%m.profraw"),
    } });
    if (!readdirSync(profiles).some((name) => name.endsWith(".profraw"))) throw new Error(`no coverage from ${target.src}`);
    const data = profiles + ".profdata";
    read(join(llvm, "llvm-profdata"), ["merge", "-sparse", profiles, "-o", data], { cwd: root });
    const exported = read(join(llvm, "llvm-cov"), ["export", "-skip-expansions", `-instr-profile=${data}`,
      target.exe, ...programs, "--sources", ...sources], { cwd: root });
    for (const region of rustReach(JSON.parse(exported), root, isTest)) regions.add(region);
  }
  return [...regions].map((region) => characterRegion(region, sourceLines));
}
