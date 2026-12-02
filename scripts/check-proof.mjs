// Fails when an end-to-end test names no row of `docs/plan/requirements.md`, or a name that is no row (#499).
import { problems } from "./proof.mjs";
import { read } from "./proof-read.mjs";

const { list, sources } = read();
const found = problems(list, sources);
for (const problem of found) console.error(`proof: ${problem}`);
process.exit(found.length === 0 ? 0 : 1);
