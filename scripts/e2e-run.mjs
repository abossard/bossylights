// `npm run test:e2e [-- --clock real]`: the browser tests. Each engine of a test runs in virtual time (`e2e/engine.ts`).
// `--clock real` runs the same tests with the real-time clock. Each other option goes to `playwright test`.
import { spawnSync } from "node:child_process";

const args = process.argv.slice(2);
const at = args.indexOf("--clock");
const clock = at < 0 ? "virtual" : args.splice(at, 2)[1];
if (clock !== "virtual" && clock !== "real") {
  console.error(`the clock is virtual or real, not ${clock}`);
  process.exit(2);
}
const run = spawnSync("playwright", ["test", ...args], { stdio: "inherit", env: { ...process.env, BOSSYLIGHTS_CLOCK: clock } });
process.exit(run.status ?? 1);
