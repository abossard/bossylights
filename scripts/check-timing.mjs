// Fails when a test compares an elapsed time with a bound under one second. See timing.mjs.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CHECKED, isTestFile, testSource, timingBounds } from "./timing.mjs";

// A line that reads the clock and waits for nothing: the check reads it as an empty line, so the line numbers stay.
const PERMITTED = [
  // The time stamp of a recorded frame (TEST-CHECKS-RUN).
  { file: "e2e/frames.ts", line: /^export const now = \(\): number => performance\.timeOrigin \+ performance\.now\(\);$/m },
];
const permitted = (path, source) => PERMITTED.filter(({ file }) => file === path).reduce((text, { line }) => text.replace(line, ""), source);

const hits = CHECKED.flatMap((dir) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.parentPath.includes("node_modules") && !entry.parentPath.includes("target"))
    .map((entry) => join(entry.parentPath, entry.name))
    .filter(isTestFile)
    .flatMap((path) => timingBounds(path, testSource(path, permitted(path, readFileSync(path, "utf8"))))),
);
for (const hit of hits) console.error(`a test depends on a time under one second: ${hit}`);
process.exit(hits.length === 0 ? 0 : 1);
