// Writes harness/locks.json of the current checkout for the tests that it has, as lockTests in harness/run.mjs does.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
const TESTS = /^(e2e\/|crates\/[^/]+\/(tests|oracle)\/)/;
const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard"], { encoding: "utf8", maxBuffer: 1 << 26 }).split("\n").filter((f) => TESTS.test(f) && existsSync(f)).sort();
writeFileSync("harness/locks.json", `${JSON.stringify(Object.fromEntries(files.map((f) => [f, createHash("sha256").update(readFileSync(f)).digest("hex")])), null, 2)}\n`);
console.log(`${files.length} tests locked`);
