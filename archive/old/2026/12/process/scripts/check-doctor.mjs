// Fails when a test has a new tag or another title and no check of Doctor says what it means for the operator. See doctor-rules.mjs.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { doctorFaults, testsIn } from "./doctor-rules.mjs";

const START = "doctor/start.txt";
const read = (file) => readFileSync(file, "utf8");
const git = (...args) => execFileSync("git", args, { encoding: "utf8" });

const tests = readdirSync("e2e", { recursive: true })
  .filter((file) => file.endsWith(".ts"))
  .flatMap((file) => testsIn(read(join("e2e", file))));
const checks = Object.fromEntries(readdirSync("doctor").filter((file) => file.endsWith(".check")).map((file) => [file, read(join("doctor", file))]));
const start = read(START);
/** The list of the first day only gets shorter. Before its first commit it has no older text. */
const first = git("log", "--diff-filter=A", "--format=%H", "--", START).trim().split("\n").at(-1);
const day = new Set((first ? git("show", `${first}:${START}`) : start).split("\n"));
const added = start.split("\n").filter((tag) => !day.has(tag));

const faults = [...doctorFaults({ tests, checks, none: read("doctor/none.txt"), start }), ...added.map((tag) => `${START} only gets shorter: ${tag} is new. Use a check or doctor/none.txt`)];
for (const fault of faults) console.error(`doctor: ${fault}`);
process.exit(faults.length === 0 ? 0 : 1);
