// Prints the test files and the hash of one row of the tree in the current folder, as JSON: { files, hash }
// (#499 part 4). `tried-run.mjs` starts it in a worktree at the commit that the owner ran.
import { readFileSync } from "node:fs";
import { read } from "./proof-read.mjs";
import { rowFiles, rowHash } from "./tried.mjs";

const files = rowFiles(process.argv[2], read().sources.flatMap((source) => source.tests));
console.log(JSON.stringify({ files, hash: rowHash(files, Object.fromEntries(files.map((path) => [path, readFileSync(path, "utf8")]))) }));
