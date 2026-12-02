// Fails when an end-to-end test or a catalog test names no row of `docs/plan/requirements.md`, or a name that is no row,
// and when the repository has a Playwright config that the proof table does not read (#499).
import { problems } from "./proof.mjs";
import { read } from "./proof-read.mjs";

const { list, sources, unread } = read();
const found = [...unread, ...problems(list, sources)];
for (const problem of found) console.error(`proof: ${problem}`);
// Not `process.exit`: it can end the process before each line is in a pipe.
process.exitCode = found.length === 0 ? 0 : 1;
