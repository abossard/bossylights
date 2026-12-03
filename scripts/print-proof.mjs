// Prints the proof table (#499): each row of `docs/plan/requirements.md` with the tests that name it, level by level.
// Below it, the rules table: each rule of `AGENTS.md` with the checks that enforce it.
import { table, tables } from "./proof.mjs";
import { read } from "./proof-read.mjs";
import { rulesTable } from "./rules.mjs";
import { readRules } from "./rules-read.mjs";

const { list, sources, light } = read();
const { rules, rows } = readRules();
console.log(tables(table(list, sources.flatMap(({ tests }) => tests), null, light), rulesTable(rules, rows)));
