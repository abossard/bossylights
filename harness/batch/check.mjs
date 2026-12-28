// The full check of a batch, in the current checkout. It runs each command to its end, with no limit of time, and keeps each log.
// Then it shows the results, and the steps of the browser tests that stopped for a long time. Use: node check.mjs OUT_FOLDER
import { spawn } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { loadavg } from "node:os";
import { join } from "node:path";

const out = process.argv[2];
mkdirSync(out, { recursive: true });
const COMMANDS = [
  ["checks", "npm run test:checks"],
  ["ui", "npm run test:ui"],
  ["clippy", "cargo fmt --all --check && CARGO_BUILD_WARNINGS=deny cargo clippy --workspace --all-targets"],
  ["browser", "npm run test:e2e"],
  ["rust", "cargo test --workspace --no-fail-fast"],
  ["release", "npm run test:release-shell"],
];
const load = () => loadavg()[0].toFixed(0);

const run = ([name, command]) => new Promise((done) => {
  const started = Date.now(), before = load(), log = createWriteStream(join(out, `${name}.log`));
  const child = spawn(command, { shell: true, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, CARGO_TARGET_DIR: join(process.cwd(), "target") } });
  child.stdout.pipe(log, { end: false });
  child.stderr.pipe(log, { end: false });
  child.on("close", (code) => {
    log.end();
    const row = { name, ok: code === 0, minutes: +((Date.now() - started) / 60000).toFixed(1), load: `${before} to ${load()}` };
    console.log(JSON.stringify(row));
    done(row);
  });
});

/** The time between two steps of each browser test, longest first. */
function stops(path) {
  if (!existsSync(path)) return null;
  const gaps = JSON.parse(readFileSync(path, "utf8")).flatMap(({ test, steps }) =>
    steps.slice(1).map((step, i) => ({ seconds: +(step.seconds - steps[i].seconds).toFixed(1), after: steps[i].step, next: step.step, test })));
  gaps.sort((a, b) => b.seconds - a.seconds);
  return { steps: gaps.length, middle: gaps[Math.floor(gaps.length / 2)]?.seconds, over5: gaps.filter((g) => g.seconds > 5).length, over10: gaps.filter((g) => g.seconds > 10).length, longest: gaps.slice(0, 12) };
}

const rows = [];
for (const command of COMMANDS) rows.push(await run(command));
const result = { at: new Date().toString(), rows, stops: stops("reports/latest/dmx.json") };
writeFileSync(join(out, "result.json"), JSON.stringify(result, null, 1));
console.log(JSON.stringify({ ...result.stops, longest: result.stops?.longest.slice(0, 6) }, null, 1));
process.exit(rows.every((r) => r.ok) ? 0 : 1);
