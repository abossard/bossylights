// Fails when a test compares an elapsed time with a bound under one second, or polls in e2e/, or gives `clock.advance` a number literal. See timing.mjs.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { advancesIn, CHECKED, isTestFile, pollsIn, testSource, timingBounds } from "./timing.mjs";

// A line that reads the clock and waits for nothing: the check reads it as an empty line, so the line numbers stay.
const PERMITTED = [
  // The time stamp of a recorded frame (TEST-CHECKS-RUN).
  { file: "e2e/frames.ts", line: /^export const now = \(\): number => performance\.timeOrigin \+ performance\.now\(\);$/m },
];
const permitted = (path, source) => PERMITTED.filter(({ file }) => file === path).reduce((text, { line }) => text.replace(line, ""), source);

const files = CHECKED.flatMap((dir) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.parentPath.includes("node_modules") && !entry.parentPath.includes("target"))
    .map((entry) => join(entry.parentPath, entry.name))
    .filter(isTestFile),
);
const hits = files.flatMap((path) => timingBounds(path, testSource(path, permitted(path, readFileSync(path, "utf8")))));
const polls = files.flatMap((path) => pollsIn(path, readFileSync(path, "utf8")));
const advances = files.flatMap((path) => advancesIn(path, readFileSync(path, "utf8")));
for (const hit of hits) console.error(`a test depends on a time under one second: ${hit}`);
for (const poll of polls) console.error(`a test polls: ${poll}`);
for (const advance of advances) console.error(`a test gives the clock a number literal, not a time from its data: ${advance}`);
process.exit(hits.length + polls.length + advances.length === 0 ? 0 : 1);
