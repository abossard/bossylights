// Runs the tests that make the result files of the cockpit (docs/design/cockpit.md), then writes the cockpit.
// It prints the output of each run and keeps the log in target/cockpit/. A failed run does not stop the next run:
// the cockpit shows it. It writes target/cockpit/runs.json: the command, the exit code, the start and the duration.
import { spawn } from "node:child_process";
import { createWriteStream, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const OUT = `${ROOT}target/cockpit`;
const SLICE = "BlackoutHold::|PlayId::next|Channels::apply_winners|scale_of|scales";
const RUNS = [
  ["npm test", "npm test"],
  ["model", "npm run model"],
  ["simulation", "cargo test -p browser-engine --test simulation && cargo test -p simulation"],
  [
    "mutants",
    `cargo mutants --no-shuffle --package engine-core --test-package engine-core --test-package browser-engine --re '${SLICE}' --jobs 4 --timeout 240 -o target/cockpit/mutants`,
  ],
];

const run = (name, command) =>
  new Promise((done) => {
    const log = createWriteStream(`${OUT}/${name.replace(" ", "-")}.log`);
    const child = spawn("sh", ["-c", command], { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
    for (const stream of [child.stdout, child.stderr]) stream.on("data", (d) => (process.stdout.write(d), log.write(d)));
    child.on("close", (code) => log.end(() => done(code ?? 1)));
  });

mkdirSync(OUT, { recursive: true });
rmSync(`${OUT}/runs.json`, { force: true });
const runs = {};
for (const [name, command] of RUNS) {
  const started = new Date();
  console.log(`\n== ${name}: ${command}`);
  const exit = await run(name, command);
  runs[name] = { command, exit, started: started.toISOString(), seconds: Math.round((Date.now() - started) / 1000) };
  writeFileSync(`${OUT}/runs.json`, `${JSON.stringify(runs, null, 2)}\n`);
}
for (const [name, r] of Object.entries(runs)) console.log(`${name}: exit ${r.exit}, ${r.seconds} s`);
