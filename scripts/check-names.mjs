// Fails when `engine-core` or `engine` names a protocol or a device outside the list
// of kinds: the engine knows "an output", the kinds live in `crates/outputs`. Also fails on
// a test file named by a milestone, ticket or review instead of what it proves, and on an old word
// for a cue, a cue stack or an FX, in the code or in the name of a file, that is not on the list `scripts/words/names.json` with its reason.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { CHECKED, KINDS, TEST_FOLDERS, datedTestNames, kindsOf, oldNames, oldPathNames, protocolNames } from "./names.mjs";

const kinds = kindsOf(readFileSync(KINDS, "utf8"));
if (kinds.length === 0) {
  console.error(`names: no OutputKind variants found in ${KINDS}`);
  process.exit(1);
}
const hits = CHECKED.flatMap((dir) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .flatMap((path) => protocolNames(path, readFileSync(path, "utf8"), kinds)),
);
for (const hit of hits) console.error(`names a protocol or device: ${hit}`);
const dated = datedTestNames(
  TEST_FOLDERS.flatMap((dir) =>
    readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && !entry.parentPath.includes("node_modules"))
      .map((entry) => join(entry.parentPath, entry.name)),
  ),
);
for (const path of dated) console.error(`test file named by a milestone, ticket or review, not by what it proves: ${path}`);
const list = JSON.parse(readFileSync("scripts/words/names.json", "utf8"));
/** The code of this project: not the reference scripts and programs of another one, and no build output. */
const OTHERS = /\/(node_modules|target|gen|oracle|reference)(\/|$)/;
const paths = list.done.flatMap((dir) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && !OTHERS.test(entry.parentPath))
    .map((entry) => join(entry.parentPath, entry.name)),
);
const oldInCode = paths.filter((path) => /\.(rs|tsx?|m?js)$/.test(path)).flatMap((path) => oldNames(path, readFileSync(path, "utf8"), list));
const old = [...oldPathNames(paths, list), ...oldInCode];
for (const hit of old) console.error(`an old word, use GLOSSARY.md or say in scripts/words/names.json why it stays: ${hit}`);
process.exit(hits.length === 0 && dated.length === 0 && old.length === 0 ? 0 : 1);
