// Checks the TLA+ model of the engine command queue (model/Slice.tla) with TLC.
// The script downloads the pinned TLA+ tools once to target/tla2tools.jar, checks the SHA-256, and runs TLC.
// It writes the TLC output to target/tlc-slice.txt and prints the end of that file.
// It fails when TLC finds a violation or fails.
// With `--trace <trace.ndjson>` it checks one trace of the simulation harness with model/SliceTrace.tla
// in target/trace/<name>/, and prints "accepted" or the event that Slice cannot take.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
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

/** TLC on the trace in `file`: 0 when Slice takes each event, else 1. */
function checkTrace(file) {
  const events = readFileSync(file, "utf8").trim().split("\n").map((line) => JSON.parse(line));
  const { data, config, lineOf } = traceModel(events);
  const folder = `${TARGET}/trace/${basename(file, ".ndjson")}`;
  mkdirSync(folder, { recursive: true });
  for (const spec of ["Slice.tla", "SliceTrace.tla"]) copyFileSync(`${ROOT}model/${spec}`, `${folder}/${spec}`);
  writeFileSync(`${folder}/TraceData.tla`, data);
  writeFileSync(`${folder}/SliceTrace.cfg`, config);
  const tlc = spawnSync(
    "java",
    ["-XX:+UseParallelGC", "-cp", JAR, "tlc2.TLC", "-metadir", `${folder}/states`, "-config", "SliceTrace.cfg", "SliceTrace.tla"],
    { cwd: folder, encoding: "utf8" },
  );
  const output = `${tlc.stdout}${tlc.stderr}`;
  writeFileSync(`${folder}/tlc.txt`, output);
  if (tlc.status === 0 && output.includes("Model checking completed. No error has been found.")) {
    console.log(`accepted: ${file}`);
    return 0;
  }
  // The last state of the error trace waits to read line l: Slice cannot take it.
  const line = [...output.matchAll(/\/\\ l = (\d+)/g)].map((match) => Number(match[1])).at(-1);
  if (output.includes("Deadlock reached") && line !== undefined) {
    console.log(`refused: event ${lineOf[line - 1]} of ${file}`);
  } else {
    console.error(`TLC failed (exit ${tlc.status ?? tlc.error?.message}): see ${folder}/tlc.txt`);
  }
  return 1;
}

const traced = process.argv.indexOf("--trace");
if (traced >= 0) process.exit(checkTrace(process.argv[traced + 1]));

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
