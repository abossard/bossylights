// Checks the TLA+ model of the engine command queue (model/Slice.tla) with TLC.
// The script downloads the pinned TLA+ tools once to target/tla2tools.jar, checks the SHA-256, and runs TLC.
// It writes the TLC output to target/tlc-slice.txt and prints the end of that file.
// It fails when TLC finds a violation or fails.
// With `--trace <runs.ndjson>` it checks each run of the simulation harness (one line of
// `cargo run -p browser-engine --example simulation`) with model/SliceTrace.tla in target/trace/<name>/<line>/.
// For each run it prints the case of the run, then "accepted" or the event that Slice cannot take.
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { once } from "node:events";
import { availableParallelism } from "node:os";
import { basename } from "node:path";
import { fileURLToPath } from "node:url";
import { traceModel } from "./model-trace.mjs";

// v1.7.4 is a fixed release. v1.8.0 is a rolling release that changes its jar, so its hash does not hold.
const JAR_URL = "https://github.com/tlaplus/tlaplus/releases/download/v1.7.4/tla2tools.jar";
const SHA256 = "936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const TARGET = `${ROOT}target`;
const JAR = `${TARGET}/tla2tools.jar`;
const OUT = `${TARGET}/tlc-slice.txt`;

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

if (!existsSync(JAR) || sha256(readFileSync(JAR)) !== SHA256) {
  console.log(`downloading ${JAR_URL}`);
  const response = await fetch(JAR_URL);
  if (!response.ok) {
    console.error(`download failed: HTTP ${response.status}`);
    process.exit(1);
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  if (sha256(bytes) !== SHA256) {
    console.error(`refused: the SHA-256 of ${JAR_URL} is ${sha256(bytes)}, not ${SHA256}`);
    process.exit(1);
  }
  mkdirSync(TARGET, { recursive: true });
  writeFileSync(JAR, bytes);
}

/** TLC on one run of the example in `folder`: "accepted" when Slice takes each event, else the refusal. */
async function checkRun(run, folder) {
  const { data, config, lineOf } = traceModel(run);
  mkdirSync(folder, { recursive: true });
  for (const spec of ["Slice.tla", "SliceTrace.tla"]) copyFileSync(`${ROOT}model/${spec}`, `${folder}/${spec}`);
  writeFileSync(`${folder}/TraceData.tla`, data);
  writeFileSync(`${folder}/SliceTrace.cfg`, config);
  const tlc = spawn(
    "java",
    // Each run has its own temporary folder: TLC writes the standard modules there, and runs side by side must not share them.
    ["-XX:+UseParallelGC", `-Djava.io.tmpdir=${folder}`, "-cp", JAR, "tlc2.TLC", "-metadir", `${folder}/states`, "-config", "SliceTrace.cfg", "SliceTrace.tla"],
    { cwd: folder },
  );
  let output = "";
  tlc.stdout.on("data", (chunk) => (output += chunk));
  tlc.stderr.on("data", (chunk) => (output += chunk));
  const [status] = await once(tlc, "close");
  writeFileSync(`${folder}/tlc.txt`, output);
  if (status === 0 && output.includes("Model checking completed. No error has been found.")) return "accepted";
  // The last state of the error trace waits to read line l: Slice cannot take it.
  const line = [...output.matchAll(/\/\\ l = (\d+)/g)].map((match) => Number(match[1])).at(-1);
  if (output.includes("Deadlock reached") && line !== undefined) return `refused: event ${lineOf[line - 1]}`;
  return `TLC failed (exit ${status}): see ${folder}/tlc.txt`;
}

/** TLC on each run in `file`, one line of the example each, some at a time: 0 when Slice takes all, else 1. */
async function checkRuns(file) {
  const runs = readFileSync(file, "utf8").trim().split("\n").map((line) => JSON.parse(line));
  const folder = `${TARGET}/trace/${basename(file, ".ndjson")}`;
  const says = [];
  let next = 0;
  const worker = async () => {
    while (next < runs.length) {
      const index = next++;
      says[index] = await checkRun(runs[index], `${folder}/${index}`);
    }
  };
  await Promise.all(Array.from({ length: availableParallelism() }, worker));
  runs.forEach((run, index) => console.log(`${run.script.case}: ${says[index]}`));
  return says.every((said) => said === "accepted") ? 0 : 1;
}

const traced = process.argv.indexOf("--trace");
if (traced >= 0) process.exit(await checkRuns(process.argv[traced + 1]));

const out = openSync(OUT, "w");
const tlc = spawnSync(
  "java",
  ["-XX:+UseParallelGC", "-cp", JAR, "tlc2.TLC", "-workers", "auto", "-metadir", `${TARGET}/tlc-states`, "-config", "Slice.cfg", "Slice.tla"],
  { cwd: `${ROOT}model`, stdio: ["ignore", out, out] },
);
closeSync(out);

const output = readFileSync(OUT, "utf8");
console.log(output.trimEnd().split("\n").slice(-15).join("\n"));
const passed = tlc.status === 0 && output.includes("Model checking completed. No error has been found.");
if (!passed) console.error(`TLC failed (exit ${tlc.status ?? tlc.error?.message}): see ${OUT}`);
process.exit(passed ? 0 : 1);
