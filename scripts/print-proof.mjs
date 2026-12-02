// Prints the proof table (#499): each row of `docs/plan/requirements.md` with the tests that name it, level by level.
import { table } from "./proof.mjs";
import { read } from "./proof-read.mjs";

const { list, sources } = read();
console.log(table(list, sources.flatMap(({ tests }) => tests)));
