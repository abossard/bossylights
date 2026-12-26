// The results of Doctor on this Mac for the next agent, in at most 20 lines: faults, accepted answers and old answers.
// Use: node scripts/doctor.mjs [--release] [FOLDER]. With --release also each check that is open, and what `doctor/none.txt` got since the last release.
// The engine makes each result (`now.json`). This script only prints it, with no name of the rig, no address and no serial number.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkOf } from "./doctor-rules.mjs";

const MOST = 20;
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const release = process.argv.includes("--release");
const { identifier } = JSON.parse(readFileSync(join(root, "shell/tauri.conf.json"), "utf8"));
const folder = process.argv.slice(2).find((arg) => !arg.startsWith("--")) ?? join(homedir(), "Library/Application Support", identifier, "doctor");

const linesOf = (file) => (existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean) : []);
const results = linesOf(join(folder, "now.json")).flatMap((line) => JSON.parse(line));
const checks = readdirSync(join(root, "doctor")).filter((file) => file.endsWith(".check")).map((file) => checkOf(readFileSync(join(root, "doctor", file), "utf8")));

const buildOf = ({ build }) => (build === null ? "development build" : `build ${build}`);
/** A check with a fault, an accepted answer or an old answer. */
const told = (each) => {
  const parts = [
    ...(each.finds.length > 0 ? [`${each.result}: ${each.finds.join(", ")}`] : []),
    ...(each.accepted.length > 0 ? [`accepted: ${each.accepted.join(", ")}`] : []),
    ...(each.result !== null && each.open !== null ? [`old: ${each.open}`] : []),
  ];
  return parts.length > 0 ? [`${each.check}: ${parts.join(". ")} (${buildOf(each)})`] : [];
};
/** Before a release each check needs an answer of the operator, or the facts of the desk. */
const open = ({ id }) => {
  const result = results.find(({ check }) => check === id);
  if (result && result.result !== null && result.result !== "Not known" && result.open === null) return [];
  return [`${id}: open${result?.open ? `, ${result.open}` : ""}`];
};
/** The lines of `none.txt` since the last release: nobody looks at these tests. */
const unseen = () => {
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  const isLine = (line) => line !== "" && !line.startsWith("#");
  const now = readFileSync(join(root, "doctor/none.txt"), "utf8").split("\n").filter(isLine);
  const before = () => {
    try {
      return git("show", `${git("describe", "--tags", "--abbrev=0").trim()}:doctor/none.txt`).split("\n");
    } catch {
      return []; // No release has the file.
    }
  };
  const old = new Set(before());
  return now.filter((line) => !old.has(line)).map((line) => `no check: ${line}`);
};

/** What the operator said of each press on Keep this. The newest line of a press counts. */
const marks = new Map(linesOf(join(folder, "results.jsonl")).flatMap((line) => { const { marked } = JSON.parse(line); return marked ? [[marked.at, marked.said]] : []; }));
const said = Object.entries(Object.groupBy(marks.values(), (word) => word ?? "no answer")).map(([word, all]) => `${word} ${all.length}`);

const lines = [...results.flatMap(told), ...(said.length > 0 ? [`Keep this: ${said.join(", ")}`] : []), ...(release ? [...checks.flatMap(open), ...unseen()] : [])];
if (lines.length === 0) lines.push(results.length === 0 ? "Doctor has no results on this Mac." : "Doctor found no fault.");
console.log((lines.length > MOST ? [...lines.slice(0, MOST - 1), `and ${lines.length - MOST + 1} more`] : lines).join("\n"));
