// Prints the proof table (#499): each row of `docs/plan/requirements.md` with the end-to-end tests that name it.
import { table } from "./proof.mjs";
import { read } from "./proof-read.mjs";

const { list, sources } = read();
console.log(table(list, sources.flatMap(({ tests }) => tests)));
