// Mutation testing of the changed lines in the pure UI layers (data, calc and controls of scripts/layers.mjs),
// with StrykerJS and the node:test tables of ui/src. Called by scripts/mutants-local.mjs (npm run mutants:diff).
// Writes target/mutants-local/ui/survivors.json: each mutant that no test notices.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { UI_FILES } from "./layers.mjs";

const ROOT = resolve(import.meta.dirname, "..");
const OUT = join(ROOT, "target/mutants-local/ui");
const PURE = ["data", "calc", "controls"];
const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 28 });

/** The layer of a file under ui/src: its own entry, else the entry of its folder. */
const layer = (file) => UI_FILES[file] ?? Object.entries(UI_FILES).find(([name]) => name.endsWith("/") && file.startsWith(name))?.[1];

const base = git("merge-base", process.argv[2] ?? "origin/main", "HEAD").trim();
const pure = (path) => path.startsWith("ui/src/") && /\.tsx?$/.test(path) && !path.endsWith(".d.ts") && PURE.includes(layer(path.slice("ui/src/".length)));
const tracked = git("diff", "--no-renames", "--name-only", base, "--", "ui/src").split("\n").filter(pure);
const untracked = git("ls-files", "--others", "--exclude-standard", "--", "ui/src").split("\n").filter(pure);

// Each changed line range, as Stryker's mutate takes it: file:start-end.
const ranges = untracked.map((file) => `${file}:1-${readFileSync(join(ROOT, file), "utf8").split("\n").length}`);
for (const file of tracked.filter((f) => existsSync(join(ROOT, f)))) {
  for (const [, start, count = "1"] of git("diff", "-U0", base, "--", file).matchAll(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/gm)) {
    if (Number(count) > 0) ranges.push(`${file}:${start}-${Number(start) + Number(count) - 1}`);
  }
}
mkdirSync(OUT, { recursive: true });
if (!ranges.length) {
  writeFileSync(join(OUT, "survivors.json"), JSON.stringify({ base, survivors: [] }, null, 2));
  console.log("mutants:ui: no changed lines in the pure UI layers");
  process.exit(0);
}
const run = spawnSync("npx", ["stryker", "run", "--mutate", ranges.join(",")], { cwd: ROOT, stdio: "inherit" });
if (run.status !== 0) throw new Error(`stryker failed (exit ${run.status})`);
const report = JSON.parse(readFileSync(join(OUT, "mutation.json"), "utf8"));
const survivors = Object.entries(report.files).flatMap(([file, { mutants }]) =>
  mutants.filter((m) => m.status === "Survived" || m.status === "NoCoverage").map((m) => ({
    package: "ui", file, line: m.location.start.line, name: `${file}:${m.location.start.line}:${m.location.start.column}: ${m.mutatorName} ${JSON.stringify(m.replacement ?? "")} (${m.status})`,
  })));
const counts = Object.values(report.files).flatMap((f) => f.mutants).reduce((n, m) => ({ ...n, [m.status]: (n[m.status] ?? 0) + 1 }), {});
writeFileSync(join(OUT, "survivors.json"), JSON.stringify({ base, counts, survivors }, null, 2));
console.log(`mutants:ui: ${JSON.stringify(counts)}, ${survivors.length} survivors`);
process.exit(survivors.length ? 1 : 0);
