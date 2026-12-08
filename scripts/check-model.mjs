// Checks the TLA+ model of the engine command queue (model/Slice.tla) with TLC.
// The script downloads the pinned TLA+ tools once to target/tla2tools.jar, checks the SHA-256, and runs TLC.
// It writes the TLC output to target/tlc-slice.txt and prints the end of that file.
// It fails when TLC finds a violation or fails.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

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
