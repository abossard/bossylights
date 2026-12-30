// Fails when the places in ui/src that break the layout system are more than in scripts/ui-baseline.json,
// or fewer and the file does not say so. `--update` writes the file, and refuses a number that rises.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { compare, countsOf, uiFaults } from "./ui.mjs";

const SOURCE = "ui/src";
const BASELINE = "scripts/ui-baseline.json";

const sources = Object.fromEntries(
  readdirSync(SOURCE, { recursive: true })
    .filter((file) => /\.(tsx|css)$|^layouts\.ts$/.test(file))
    .map((file) => [file, readFileSync(join(SOURCE, file), "utf8")]),
);
const faults = uiFaults(sources);
const counts = countsOf(faults);
const update = process.argv.includes("--update");
const baseline = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, "utf8")) : undefined;
const { rose, fell } = baseline ? compare(counts, baseline) : { rose: [], fell: [] };

for (const { rule, from, to } of rose) {
  console.log(`${rule} rose from ${from} to ${to}`);
  for (const [file, places] of Object.entries(Object.groupBy(faults.filter((each) => each.rule === rule), (each) => each.file))) console.log(`  ${file} ${places.length}`);
}
for (const { rule, from, to } of fell) console.log(`${rule} fell from ${from} to ${to}`);

if (update) {
  if (rose.length > 0) process.exit(1);
  writeFileSync(BASELINE, `${JSON.stringify(counts, null, 2)}\n`);
} else if (!baseline || rose.length > 0 || fell.length > 0) {
  console.log(baseline && rose.length > 0 ? "check-ui: fix the places that rose" : `check-ui: run "node scripts/check-ui.mjs --update"`);
  process.exit(1);
}
