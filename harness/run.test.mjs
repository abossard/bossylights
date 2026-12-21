// Tests of the agent harness at its command line. A stub takes the place of the agents.
// Each case builds a small repository with a plan, runs the harness, and reads the plan and the git history.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { refuse } from "./hook.mjs";
import { covers, nextItem, orchestratorUsage, scoutEval, usage } from "./run.mjs";
import { convert, items as planItems, move } from "./plan.mjs";
import { FLOW_END, FLOW_START, README, flowBlock } from "./flow.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));

// The stub agent: it does the next step of its role from the scenario file, then prints the answer.
const STUB = `
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
const role = process.env.HARNESS_ROLE, id = process.env.HARNESS_ITEM, root = process.env.HARNESS_ROOT, dir = process.env.STUB_DIR;
const steps = JSON.parse(readFileSync(join(dir, "scenario.json"), "utf8"))[role] ?? [{}];
const counter = join(dir, "count-" + role);
const n = existsSync(counter) ? Number(readFileSync(counter, "utf8")) : 0;
writeFileSync(counter, String(n + 1));
writeFileSync(join(dir, "args-" + role + "-" + (n + 1) + ".json"), JSON.stringify(process.argv.slice(2)));
const step = steps[Math.min(n, steps.length - 1)];
const fill = (text) => text.replaceAll("{ID}", id);
for (const [path, content] of Object.entries(step.files ?? {})) {
  const target = join(root, fill(path));
  if (content === null) { rmSync(target, { force: true }); continue; }
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, fill(content));
}
if (role === "scout" && !existsSync(join(root, "harness/out", id, "scout.md"))) { mkdirSync(join(root, "harness/out", id), { recursive: true }); writeFileSync(join(root, "harness/out", id, "scout.md"), "- works"); }
// "tick": the agent moves the folder of an item to done, which only the script may do.
if (step.tick) { const name = readdirSync(join(root, "plan/open")).find((d) => d.endsWith("-" + step.tick)); mkdirSync(join(root, "plan/done"), { recursive: true }); renameSync(join(root, "plan/open", name), join(root, "plan/done", name)); }
console.log(JSON.stringify({ session_id: "stub", total_cost_usd: 0.01, structured_output: step.answer ?? { status: "done" }, state: step.state, silent: step.silent, after: step.after }));
`;

// The stub of TUIOS: a pane runs the stub agent when it gets a prompt, and its answer goes to the answer file of the prompt. A silent step writes no answer.
// An agent can write the file "mute" with "/model" or "/effort": that command then shows no confirmation. It can write the file "gone"
// with the name of a pane: that pane then gives no state until a new agent starts. It can write the file "ask" with a question: "/model" then shows that
// question, and only the answer "choose 1" to "Switch model?" sets the model. It can write the file "visible" with the name of a pane: that pane then
// refuses "--minimize". It can write the file "renamed" with the name of a pane: that pane then answers only to its id "id-<name>", as a pane that its worker
// renamed. A step with "after" changes the pane in the wait of 15 minutes for work: "work" runs the next step, another value is the new state.
const TUIOS = `
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const dir = process.env.STUB_DIR, args = process.argv.slice(2);
writeFileSync(join(dir, "tuios.log"), JSON.stringify(args) + "\\n", { flag: "a" });
const opt = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
const ref = opt("--name") ?? opt("-w") ?? opt("--window") ?? args[3], name = ref?.replace(/^id-/, ""), file = join(dir, "pane-" + name + ".json");
const flag = (f) => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), "utf8") : "");
const pane = existsSync(file) && !(ref === name && flag("renamed") === name) ? JSON.parse(readFileSync(file, "utf8")) : null;
const save = (p) => writeFileSync(file, JSON.stringify(p));
const print = (o) => console.log(JSON.stringify(o));
const work = (p, text, prompt = /\`(harness\\/out\\/[^\`]+)-prompt\\.md\`/.exec(text)[1]) => {
  const [, , id, role] = prompt.split("/");
  const r = spawnSync("node", [join(dir, "agent.mjs")], { encoding: "utf8", env: { ...process.env, HARNESS_ROLE: role, HARNESS_ITEM: id, HARNESS_ROOT: process.cwd() } });
  const out = JSON.parse(r.stdout);
  p.state = out.state ?? "idle";
  p.after = out.after;
  p.text = text;
  if (p.state !== "needs_input" && !out.silent) writeFileSync(prompt + "-answer.json", JSON.stringify(out.structured_output));
  save(p);
};
const [verb, what] = args;
if (verb === "set-agent-meta" && flag("no-meta")) { print({ error: "summary unavailable" }); process.exit(1); }
if (verb === "get-agent-state") print(pane && flag("gone") !== name ? { success: true, state: pane.state, program_status: pane.program_status, harness_id: pane.harness_id } : { error: "no window" });
else if (verb === "capture-pane") console.log(pane?.screen ?? "");
else if (verb === "list-windows") {
  const windows = Array.from({ length: Number(flag("process-count")) }, (_, i) => "process-" + (i + 1))
    .filter((n) => existsSync(join(dir, "pane-" + n + ".json"))).map((name) => ({ id: "id-" + name, name }));
  if (flag("no-list")) { print({ error: "listing unavailable" }); process.exitCode = 1; } else print({ success: true, windows });
}
else if (verb === "close-window" && flag("no-close")) { print({ error: "not closed" }); process.exitCode = 1; }
else if (verb === "close-window") { rmSync(file, { force: true }); print({ success: true }); }
else if ((verb === "start-agent" || verb === "new-window") && flag("refuse-start")) { console.error(flag("refuse-start")); process.exit(1); }
// Do not run the command of a process pane. Run the scenario at window-exit, with an exit status independent of the answer.
else if (verb === "new-window") {
  const n = Number(flag("process-count")) + 1;
  writeFileSync(join(dir, "process-count"), String(n));
  const job = args.slice(args.indexOf("--") + 1).map((a) => a.includes("harness/out/") && a.endsWith(".json") && existsSync(a) ? readFileSync(a, "utf8") : a).join(" ");
  writeFileSync(join(dir, "pane-process-" + n + ".json"), JSON.stringify({ job }));
  writeFileSync(join(dir, "job-" + n), job);
  console.log("id-process-" + n);
}
else if (verb === "wait-for" && what === "window-exit") {
  const exit = flag("process-exit");
  if (!pane?.job) print({ error: "no process pane" });
  else if (exit === "timeout") print({ error: "timed out" });
  else {
    const prompt = /(harness\\/out\\/[A-Z0-9-]+\\/[a-z-]+)-prompt\\.md/.exec(pane.job)[1];
    if (!pane.state) work(pane, pane.job, prompt);
    print({ condition: what, window: ref, exit_code: exit === "unknown" ? undefined : Number(exit) });
  }
}
else if (verb === "start-agent") { for (const f of ["gone", "renamed"]) rmSync(join(dir, f), { force: true }); const p = { state: "idle", screen: "", harness_id: what === "copilot" ? "copilot" : "claude-code" }; save(p); work(p, opt("--prompt") ?? opt("-i")); console.log("id-" + name); }
else if (verb === "send-text") { pane.typed = args.at(-1); save(pane); print({ success: true }); }
else if (verb === "send-keys") {
  const [command, value] = pane.typed.split(" ");
  if (command === "/model" && flag("ask")) { pane.state = "needs_input"; pane.ask = { lines: [flag("ask")], prompt_id: "p1", value }; }
  else if (command === "/model" && flag("mute") !== "/model") pane.screen += "Set model to " + value;
  else if (command === "/effort" && flag("mute") !== "/effort") pane.screen += "Set effort level to " + value;
  if (command.startsWith("/")) save(pane);
  else work(pane, pane.typed);
}
else if (verb === "wait-for" && what === "agent-state" && pane?.after && opt("--until") === "working" && opt("--timeout") === "900000") {
  const after = pane.after;
  if (after === "work") { work(pane, pane.text); print({ success: true }); }
  else { pane.state = after; pane.after = undefined; save(pane); print({ error: "timed out" }); }
}
// "finish": a pane that works on a job ends it at the first wait for its end.
else if (verb === "wait-for" && what === "agent-state" && pane?.finish && opt("--until").split(",").includes("idle")) { writeFileSync(pane.finish, JSON.stringify({ status: "done" })); pane.state = "idle"; pane.finish = undefined; save(pane); print({ success: true }); }
else if (verb === "wait-for" && what === "agent-state") print(pane && opt("--until").split(",").includes(pane.state) ? { success: true } : { error: "timed out" });
else if (verb === "wait-for" && what === "window-output") print(pane && new RegExp(opt("--pattern")).test(pane.screen + (pane.ask?.lines.join("\\n") ?? "")) ? { success: true } : { error: "timed out" });
else if (verb === "peek-prompt") print(pane?.ask ?? { prompt: "Allow the command?" });
else if (verb === "respond" && pane?.ask?.lines[0].includes("Switch model?") && opt("--prompt-id") === pane.ask.prompt_id && args.slice(-3).join(" ") === "choose 1 --json") {
  pane.screen += "Set model to " + pane.ask.value; pane.state = "idle"; pane.ask = undefined; save(pane); print({ success: true });
}
else if (verb === "respond") print({ error: "prompt_changed" });
else if (verb === "set-window" && args.includes("--minimize") && flag("visible") === name) print({ error: "the pane cannot be minimized" });
else print({ success: true });
`;

// The gate and the item test of the small repository. Each line of a test file names a file that must exist.
// A line in quotes holds the tags, and a line that starts with // is a comment. The line ONCE fails on the first run only. The line HANG prints one line,
// starts a process that waits in the process group of the run and one that waits in a process group of its own, and then waits: on SIGINT it marks its test
// "interrupted". Each pid that it starts goes to harness/out/tree.json. The run writes a results file like Playwright.
const CHECK = `
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
const dir = "e2e/workflows";
const files = process.argv.length > 2 ? process.argv.slice(2).map((f) => f.replace(/:\\d+$/, "")) : existsSync(dir) ? readdirSync(dir).map((f) => dir + "/" + f) : [];
const specs = files.map((f) => {
  const lines = readFileSync(f, "utf8").split("\\n").filter(Boolean);
  const tags = lines.filter((l) => l.startsWith('"')).join(" ").match(/@[A-Za-z0-9-]+/g) ?? [];
  const once = lines.includes("ONCE") && !existsSync(".once");
  if (once) writeFileSync(".once", "");
  const mutated = ["crates/rig/src/lib.rs", "crates/outputs/src/lib.rs"].filter(existsSync).map((f) => readFileSync(f, "utf8")).join("\\n");
  const mutant = /^mutated (\\S+)/m.exec(mutated)?.[1];
  if (mutant || (mutated && process.argv.length === 2)) writeFileSync("harness/out/ui-mutants", (mutant ?? "full") + "\\n", { flag: "a" });
  const missing = lines.filter((l) => !l.startsWith('"') && !l.startsWith("//") && l !== "ONCE" && l !== "HANG" && (l.startsWith("ui ") ? mutated.includes("mutated " + l.slice(3)) : !existsSync(l)));
  const ok = !once && missing.length === 0;
  return { title: f, file: f, line: 1, tags, ok, missing, hang: lines.includes("HANG") || (mutant === "fade" && existsSync("harness/out/slow-ui")), tests: [{ results: [{ error: ok ? undefined : { message: "\\x1b[31mERROR: needs " + (missing.join(", ") || "a second run") + "\\x1b[39m" } }] }] };
});
mkdirSync("test-results", { recursive: true });
const hang = specs.filter((s) => s.hang);
if (hang.length) {
  process.on("SIGINT", () => { writeFileSync("test-results/results.json", JSON.stringify({ suites: [{ specs: hang.map((s) => ({ ...s, ok: false, tests: [{ results: [{ status: "interrupted" }] }] })) }] })); process.exit(130); });
  console.log("test rig::slow has been running for over 60 seconds");
  for (const detached of [false, true]) writeFileSync("harness/out/tree.json", spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { detached, stdio: detached ? "ignore" : "inherit" }).pid + "\\n", { flag: "a" });
  setInterval(() => {}, 1000);
} else {
  writeFileSync("test-results/results.json", JSON.stringify({ suites: [{ specs }] }));
  for (const s of specs) if (!s.ok) { console.log("  ✘  1 [page] › " + s.file + ":1:1 › " + s.title); console.log("ERROR: " + s.title + " needs " + (s.missing.join(", ") || "a second run")); process.exit(1); }
}
`;

// The Rust tests of the small repository: they fail when the file "broken" or "harness/out/broken" exists. Each run adds its arguments and its target folder to a mark.
// The file "harness/out/rust-fails" makes the test patch_dimmer fail with the output of cargo test: always, or "once" on the first run only.
// The formatter of the Rust tests in the place of rustfmt: it adds the line "// formatted" once.
const FMT = `
import { readFileSync, writeFileSync } from "node:fs";
for (const f of process.argv.slice(2)) { const t = readFileSync(f, "utf8"); if (!t.endsWith("\\n// formatted\\n")) writeFileSync(f, t.trimEnd() + "\\n// formatted\\n"); }
`;

const RUST = `
import { existsSync, readFileSync, writeFileSync } from "node:fs";
writeFileSync("harness/out/rust-ran", JSON.stringify({ args: process.argv.slice(2).join(" "), target: process.env.CARGO_TARGET_DIR ?? null }) + "\\n", { flag: "a" });
if (existsSync("broken") || existsSync("harness/out/broken")) { console.log("ERROR: a Rust test fails"); process.exit(1); }
const fails = existsSync("harness/out/rust-fails") && (readFileSync("harness/out/rust-fails", "utf8") !== "once" || !existsSync("harness/out/rust-once"));
if (fails) {
  writeFileSync("harness/out/rust-once", "");
  console.log("     Running tests/patch.rs (target/debug/deps/patch-1)\\n\\nrunning 2 tests\\ntest patch_dimmer ... FAILED\\ntest patch_rgb ... ok\\n\\nfailures:\\n\\n---- patch_dimmer stdout ----\\n\\nthread 'patch_dimmer' panicked at crates/rig/tests/patch.rs:7:5:\\nassertion \`left == right\` failed\\n  left: 0\\n right: 255\\nnote: run with \`RUST_BACKTRACE=1\` environment variable to display a backtrace\\n\\n\\nfailures:\\n    patch_dimmer\\n\\ntest result: FAILED. 1 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.01s\\n");
  console.log("error: test failed, to rerun pass \`-p rig --test patch\`");
  process.exit(101);
}
`;

// The mutation tests of the small repository, in the place of cargo mutants. Each added line "mutant <name>" of the diff is a mutant. A name in
// .cargo/mutants.toml takes the mutant out, unless the call has --no-config. A file of crates/rig/tests/ that has the name catches the mutant.
// A source file with the line HANG gets the mark of a mutation, and the run waits. The file harness/out/broken makes the tests fail with no mutation.
const MUTANTS = `
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { matchesGlob } from "node:path";
const args = process.argv.slice(2), include = [], exclude = [], files = [], paths = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i], flag = a.split("=")[0];
  if (a === "--test-tool" || a === "--cargo-test-arg") { i++; continue; }
  if (["--re", "-F", "--exclude-re", "-E", "--file"].includes(flag)) {
    const pattern = a.includes("=") ? a.slice(flag.length + 1) : args[++i];
    if (flag === "--file") files.push(pattern);
    else (flag === "--re" || flag === "-F" ? include : exclude).push(new RegExp(pattern));
  } else if (!a.startsWith("-")) paths.push(a);
}
const [diff, out] = paths;
const config = !args.includes("--no-config") && existsSync(".cargo/mutants.toml") ? readFileSync(".cargo/mutants.toml", "utf8") : "";
const mutants = new Map();
let file, source;
for (const line of readFileSync(diff, "utf8").split("\\n")) {
  if (line.startsWith("+++ b/")) { file = line.slice(6); source = readFileSync(file, "utf8").split("\\n"); }
  const m = /^\\+(?:.*\\/\\/ )?mutant (\\S+)$/.exec(line);
  if (!m || config.includes(m[1])) continue;
  const text = line.slice(1), at = source.indexOf(text) + 1;
  // In a Rust fixture, the comment names the function. Its last line of code has one &&.
  // The function span starts after a blank line or the impl header, before any docs and attributes.
  const binary = text.includes("&&"), column = binary ? text.indexOf("&&") + 1 : 1;
  const first = binary ? source.slice(0, at).findLastIndex((s) => !s || s.startsWith("impl ")) + 2 : at, last = binary ? at + 1 : at;
  const fn = { function_name: m[1], return_type: "-> bool", span: {
    start: { line: first, column: source[first - 1].search(/\\S/) + 1 }, end: { line: last, column: source[last - 1].length + 1 },
  } };
  const span = { start: { line: at, column }, end: { line: at, column: binary ? column + 2 : text.length + 1 } };
  const change = "replace " + (binary ? "&& with || in " : "") + m[1], name = file + ":" + at + ":" + column + ": " + change;
  const replacement = binary ? "||" : "mutated " + m[1], after = binary ? text.replace("&&", replacement) : replacement;
  const patch = "--- " + file + "\\n+++ " + change + "\\n@@ -" + at + ",1 +" + at + ",1 @@\\n-" + text + "\\n+" + after + "\\n";
  mutants.set(name, { name, file, package: file.split("/")[1], function: fn, span, genre: binary ? "BinaryOperator" : "FnValue", replacement, diff: patch });
}
let names = [...mutants.keys()];
const word = (name) => mutants.get(name).function.function_name;
if (files.length) names = names.filter((name) => files.some((p) => matchesGlob(name.split(":")[0], p)));
// cargo-mutants 27.1.0 ignores --re for a field deletion but respects --file.
names = names.filter((name) => (word(name) === "field" || !include.length || include.some((p) => p.test(name))) && !exclude.some((p) => p.test(name)));
if (args.includes("--list")) {
  console.log(args.includes("--json") ? JSON.stringify(names.map((n) => mutants.get(n))) : names.join("\\n"));
  process.exit(0);
}
if (args.includes("--iterate")) throw new Error("--iterate omits timeouts");
const nextest = args.includes("nextest");
const badReport = nextest && process.env.STUB_REPORT;
if (process.env.STUB_DOCS) {
  const prefix = "--cargo-test-arg=--config-file=";
  const path = args.find((a) => a.startsWith(prefix))?.slice(prefix.length);
  writeFileSync("harness/out/order.jsonl", JSON.stringify({ args: args.slice(2), path, profile: path && readFileSync(path, "utf8") }) + "\\n", { flag: "a" });
}
writeFileSync("harness/out/selection.jsonl", JSON.stringify(names.map(word).sort()) + "\\n", { flag: "a" });
if (existsSync("harness/out/broken")) { console.log("FAILED   Unmutated baseline"); process.exit(4); }
const hang = [...new Set(names.map((n) => n.split(":")[0]))].find((f) => readFileSync(f, "utf8").includes("HANG"));
if (hang) {
  writeFileSync(hang, readFileSync(hang, "utf8") + "/* ~ changed by cargo-mutants ~ */\\n");
  console.log("MUTATED " + hang);
  setInterval(() => {}, 1000);
} else {
  const tests = existsSync("crates/rig/tests") ? readdirSync("crates/rig/tests").map((f) => readFileSync("crates/rig/tests/" + f, "utf8")).join("\\n") : "";
  // A partial run writes outcomes for the completed mutations, then stops before it tests gap.
  const partial = existsSync("harness/out/partial");
  const completed = names.filter((n) => !partial || word(n) !== "gap");
  const timeout = completed.filter((n) => word(n) === "slow" && existsSync("harness/out/slow-crate"));
  const unviable = completed.filter((n) => process.env.STUB_BUILD_ERROR && word(n) === "reject");
  const caught = completed.filter((n) => !unviable.includes(n) && (tests.includes(word(n)) || (badReport && word(n) === "drop")));
  const missed = completed.filter((n) => !caught.includes(n) && !timeout.includes(n) && !unviable.includes(n));
  mkdirSync(out + "/mutants.out", { recursive: true });
  for (const [f, list] of [["caught.txt", caught], ["missed.txt", missed], ["timeout.txt", timeout], ["unviable.txt", unviable]]) writeFileSync(out + "/mutants.out/" + f, list.map((n) => n + "\\n").join(""));
  mkdirSync(out + "/mutants.out/diff", { recursive: true });
  const outcomes = completed.map((n, i) => {
    const { file, diff } = mutants.get(n);
    writeFileSync(out + "/mutants.out/diff/" + i + ".diff", diff);
    // Cargo reports both compiler rejections and file copy failures as Build failures with exit code 101.
    if (unviable.includes(n)) {
      const log_path = "log/" + i + ".log";
      mkdirSync(out + "/mutants.out/log", { recursive: true });
      writeFileSync(out + "/mutants.out/" + log_path, ["*** cargo nextest run --no-run", process.env.STUB_BUILD_ERROR,
        "error: could not compile the crate due to 1 previous error", "*** result: Failure(101)"].join("\\n"));
      return { scenario: { Mutant: { name: n, file } }, summary: "Unviable", log_path, diff_path: "diff/" + i + ".diff",
        phase_results: [{ phase: "Build", process_status: { Failure: 101 } }] };
    }
    const invalid = word(n) === "drop" && badReport;
    const process_status = timeout.includes(n) ? "Timeout" : !caught.includes(n) ? "Success" : { Failure: nextest && !invalid ? 100 : 101 };
    const phase_results = invalid === "missing" ? undefined : [{ phase: "Test", process_status }];
    return { scenario: { Mutant: { name: n, file } }, phase_results, summary: timeout.includes(n) ? "Timeout" : caught.includes(n) ? "CaughtMutant" : "MissedMutant", diff_path: "diff/" + i + ".diff" };
  });
  const path = out + "/mutants.out/outcomes.json", start = new Date().toISOString();
  const report = (outcomes, start_time = start) => writeFileSync(path, JSON.stringify({ start_time, outcomes }));
  if (process.env.STUB_EVENTS && missed.length) {
    // The observer gets the miss before the command can finish. Only the final report goes to the UI check.
    const { execFile } = await import("node:child_process"), { promisify } = await import("node:util");
    const wait = async (cursor, flags = ["--timeout", "1"]) => {
      const args = ["harness/run.mjs", "wait", ...flags, ...(cursor == null ? [] : ["--after", String(cursor)])];
      const env = { ...process.env, HARNESS_ORCHESTRATOR: undefined, TUIOS_PANE_ID: undefined, TUIOS_ENV: undefined };
      return JSON.parse((await promisify(execFile)(process.execPath, args, { env })).stdout);
    };
    const { cursor } = await wait();
    report(outcomes, "2000-01-01T00:00:00Z");
    const stale = await wait(cursor);
    writeFileSync(path, '{"start_time":"' + start + '","outcomes":[');
    const partial = await wait(cursor);
    const [miss] = outcomes, { file } = miss.scenario.Mutant;
    const other = { ...miss, scenario: { Mutant: { file, name: file + ":4:1: replace other" } } };
    const observer = wait(cursor, []);
    report([{ scenario: "Baseline", summary: "Success" }, other, miss, miss]);
    const live = await observer;
    report([miss]);
    const repeat = await wait(live.cursor);
    writeFileSync("harness/out/observed.json", JSON.stringify({ cursor, stale, partial, live, repeat }));
  }
  report(outcomes);
  if (partial) await new Promise(() => setInterval(() => {}, 1000));
  for (const n of missed) console.log("MISSED   " + n);
  process.exit(timeout.length ? 3 : missed.length ? 2 : 0);
}
`;

const sh = (command, cwd, env = {}) => spawnSync(command, { cwd, shell: true, encoding: "utf8", env: { ...process.env, ...env } });

/** Each process that a HANG run started is gone at the end of the run. A zombie is gone. */
const treeGone = (r) => {
  const pids = readFileSync(join(r.root, "harness/out/tree.json"), "utf8").trim().split("\n");
  assert.ok(pids.length >= 2, "the run started a tree");
  assert.deepEqual(spawnSync("ps", ["-o", "pid=,stat=", "-p", pids.join(",")], { encoding: "utf8" }).stdout.split("\n").filter((l) => l.trim() && !/\sZ/.test(l)), [], "no process of the tree is alive");
};

// A plan in the text form of a checklist becomes the folders of plan/.
function writePlan(root, text) {
  rmSync(join(root, "plan"), { recursive: true, force: true });
  for (const [path, body] of convert(text)) { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), body); }
}

// Items: a list of workflows, or an object with a list for each section.
function makeRepo(items, scenario, extraEnv = {}) {
  const sections = Array.isArray(items) ? { Workflows: items } : items;
  const base = mkdtempSync(join(tmpdir(), "harness-"));
  const root = join(base, "repo"), stub = join(base, "stub");
  mkdirSync(join(root, "harness"), { recursive: true });
  mkdirSync(stub);
  for (const part of ["run.mjs", "hook.mjs", "plan.mjs", "prompts", "schemas"]) cpSync(join(HERE, part), join(root, "harness", part), { recursive: true });
  // The tests keep a scout in the GitHub Copilot CLI, so its code stays tested; the project runs the scout in Claude Code.
  const real = JSON.parse(readFileSync(join(HERE, "config.json"), "utf8"));
  const config = { ...real, roles: { ...real.roles, scout: { model: "gpt-6.2-sol", effort: "xhigh" } }, first: [], sequence: ["Workflows", "Harness"], needsTest: ["Workflows"], owner: ["NIGHT"], mayChangeGate: [], external: [], sizeOf: {}, before: {}, gate: ["node check.mjs"], itemTest: "node check.mjs {files}", results: "test-results/results.json", transcripts: join(base, "transcripts"), scoutTranscripts: join(base, "copilot"), triage: "node check.mjs {tests}", rustTriage: "node rust.mjs {rerun} -- --exact {tests}", reworkGate: ["node rust.mjs"], rustTest: "node rust.mjs {crate} {targets}", rustFormat: "node fmt.mjs {files}",
    mutants: { ...real.mutants, coordination: { "crates/rig/src/lib.rs": ["ready", "send", "Output::ready"] }, list: "node mutants.mjs --list {diff}", run: "node mutants.mjs {diff} {out}", ui: "node check.mjs {files}" } };
  if (extraEnv.STUB_DOCS) {
    for (const tool of ["cargo", "cargo-nextest"]) writeFileSync(join(stub, tool), "#!/bin/sh\nexit 127\n", { mode: 0o755 });
    extraEnv = { ...extraEnv, PATH: `${stub}:${process.env.PATH}`, CARGO: join(stub, "cargo") };
  }
  config.mutants.nextest = { available: 'test "$STUB_TOOL" = yes', docs: 'test "$(basename {crate})" = rig && echo "$STUB_DOCS"' };
  writeFileSync(join(root, "harness/config.json"), JSON.stringify(config));
  writeFileSync(join(root, "check.mjs"), CHECK);
  writeFileSync(join(root, "rust.mjs"), RUST);
  writeFileSync(join(root, "fmt.mjs"), FMT);
  writeFileSync(join(root, "mutants.mjs"), MUTANTS);
  writeFileSync(join(root, ".gitignore"), "/harness/out\n/test-results\n/.once\n");
  writePlan(root, `# Plan\n\n${Object.entries(sections).map(([name, list], i) => `## ${i + 1}. ${name}\n\n${list.map((it) => `- [ ] ${it}`).join("\n")}\n`).join("\n")}\n## 5. Handover log\n\n## 6. Removed code\n`);
  writeFileSync(join(stub, "agent.mjs"), STUB);
  writeFileSync(join(stub, "tuios.mjs"), TUIOS);
  writeFileSync(join(stub, "scenario.json"), JSON.stringify(scenario));
  sh(`git init -q --bare "${join(base, "origin.git")}"`, base);
  sh(`git init -q -b main && git add -A && git -c user.name=t -c user.email=t@t commit -q -m start && git remote add origin "${join(base, "origin.git")}" && git push -q origin main`, root);
  const env = { HARNESS_AGENT: `node ${join(stub, "agent.mjs")}`, HARNESS_TUIOS: `node ${join(stub, "tuios.mjs")}`, STUB_DIR: stub, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t", HARNESS_FREEHAND_MODEL: undefined, ...extraEnv };
  return {
    root,
    run: (args = "") => sh(`node harness/run.mjs ${args}`, root, env),
    step: (command, overrides = {}) => JSON.parse(sh(`node harness/run.mjs ${command}`, root, { ...env, ...overrides }).stdout),
    config: (extra) => { const path = join(root, "harness/config.json"), now = JSON.parse(readFileSync(path, "utf8")); writeFileSync(path, JSON.stringify({ ...now, ...extra, timeoutMinutes: { ...now.timeoutMinutes, ...extra.timeoutMinutes } })); },
    file: (path, text) => { if (text === null) return rmSync(join(root, path), { force: true }); if (path === "PLAN.md" && /- \[[ x]\] /.test(text)) return writePlan(root, text); mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); },
    plan: () => Object.fromEntries(planItems(root).map((it) => [it.id, it.done])),
    model: (role, n) => { const args = JSON.parse(readFileSync(join(stub, `args-${role}-${n}.json`), "utf8")); return `${args[args.indexOf("--model") + 1]} ${args[args.indexOf("--effort") + 1]}`; },
    tuios: () => readFileSync(join(stub, "tuios.log"), "utf8").trim().split("\n").map((l) => JSON.parse(l)),
    calls: (role) => (existsSync(join(stub, `count-${role}`)) ? Number(readFileSync(join(stub, `count-${role}`), "utf8")) : 0),
    git: (args) => sh(`git ${args}`, root, env).stdout.trim(),
  };
}

const writeTestsStep = { files: { "e2e/workflows/{ID}.spec.ts": 'impl-{ID}\n"@{ID}"' } };
const writeCodeStep = { files: { "impl-{ID}": "x" } };
const pass = { answer: { verdict: "pass", findings: [] } };
const fail = { answer: { verdict: "fail", findings: [{ severity: "blocker", file: "impl", text: "The value is fixed." }] } };
const one = { answer: { slices: [{ name: "ONE", text: "one" }] } };
// A GitHub Copilot transcript of a scout step with 400k tokens of context.
const longScout = [{ type: "user.message", timestamp: "2999-01-01T00:00:00Z", data: { content: "Read the file `harness/out/{ID}/scout-prompt.md`" } },
  { type: "session.usage_record", timestamp: "2999-01-01T00:01:00Z", id: "{ID}-1", data: { usage: { model: "gemini-4-neon", copilotUsage: { tokenDetails: [{ tokenType: "input", tokenCount: 1000 }, { tokenType: "cache_read", tokenCount: 400000 }, { tokenType: "output", tokenCount: 100 }] } } } }].map((e) => JSON.stringify(e)).join("\n");
// Transcripts of a turn that ends with tool calls that did not run (IDLE-NUDGE): a Claude Code build pane, and a GitHub Copilot scout pane.
const jsonl = (list) => list.map((e) => JSON.stringify(e)).join("\n");
const claudeStop = jsonl([{ type: "user", timestamp: "2999-01-01T00:00:00Z", message: { content: "Read the file `harness/out/{ID}/write-code-prompt.md`" } },
  { type: "assistant", timestamp: "2999-01-01T00:01:00Z", message: { id: "m1", content: [{ type: "tool_use", id: "t1", name: "Bash" }] } },
  { type: "user", timestamp: "2999-01-01T00:01:30Z", message: { content: [{ type: "tool_result", tool_use_id: "t1" }] } },
  { type: "assistant", timestamp: "2999-01-01T00:01:50Z", message: { id: "m2", content: [{ type: "tool_use", id: "t2", name: "Grep" }] } },
  { type: "assistant", timestamp: "2999-01-01T00:02:00Z", message: { id: "m2", content: [{ type: "tool_use", id: "t3", name: "Read" }] } }]);
const copilotStop = jsonl([{ type: "user.message", timestamp: "2999-01-01T00:00:00Z", data: { content: "Read the file `harness/out/{ID}/scout-prompt.md`" } },
  { type: "assistant.message", timestamp: "2999-01-01T00:01:00Z", data: { toolRequests: [{ toolCallId: "c1", name: "grep" }, { toolCallId: "c2", name: "view" }] } },
  { type: "hook.end", timestamp: "2999-01-01T00:01:30Z", data: { hookType: "preToolUse" } },
  { type: "assistant.turn_end", timestamp: "2999-01-01T00:02:00Z", data: {} }]);

const freehand = { HARNESS_FREEHAND_MODEL: "gpt-6.3-astra", HARNESS_ORCHESTRATOR: "lead-23", TUIOS_PANE_ID: undefined };
const readEvents = (r) => readFileSync(join(r.root, "harness/out/events.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
function checkEnd(r, out) {
  const events = readEvents(r), end = events.at(-1);
  assert.ok(end.run);
  assert.equal(end.type, "end");
  assert.equal(end.code, out.status);
  const current = events.filter((e) => e.run === end.run);
  assert.deepEqual(current.filter((e) => e.type === "end"), [end]);
  const late = r.step("wait --timeout 1");
  assert.equal(late.reason, "end");
  assert.deepEqual(late.event, end);
  assert.notEqual(late.cursor, undefined);
  assert.deepEqual(readEvents(r), events, "wait only reads the run");
  return current;
}
const cases = [
  {
    name: "a workflow goes from a failing test to a commit that is pushed",
    env: { HARNESS_ORCHESTRATOR: undefined, TUIOS_PANE_ID: undefined, TUIOS_ENV: undefined },
    items: ["FIRST First workflow. (Q1)", "NIGHT The night."],
    scenario: { "size-item": [one], "write-tests": [writeTestsStep], "write-code": [writeCodeStep], review: [pass] },
    check: (r, out) => {
      assert.deepEqual(r.plan(), { FIRST: true, NIGHT: false });
      assert.match(r.git("log --format=%s -1"), /^FIRST: First workflow/);
      assert.equal(r.git("status --porcelain"), "");
      assert.equal(r.git("rev-parse HEAD"), r.git("rev-parse origin/main"));
      assert.equal(out.status, 0);
      checkEnd(r, out);
      assert.ok(!existsSync(join(r.root, "../stub/tuios.log")));
    },
  },
  {
    name: "build-plan: the lead sees each batch once and a failed summary does not change the results",
    items: ["FIRST First workflow."],
    env: { HARNESS_ORCHESTRATOR: "lead-23", TUIOS_PANE_ID: "caller", STUB_EVENTS: "1" },
    files: { "../stub/no-meta": "1", "harness/out/events.jsonl": '{"run":"old","type":"end","code":4}\n' },
    args: "build-plan --panes tuios --once",
    scenario: { "size-item": [one], review: [pass],
      "write-tests": [{ files: { "e2e/workflows/first.spec.ts": 'impl-FIRST\nui glow\n"@FIRST"', "crates/rig/tests/kill.rs": "field flip" } }],
      "write-code": [{ files: { ...writeCodeStep.files, "crates/outputs/src/lib.rs": "mutant field\n",
        "crates/rig/src/lib.rs": "mutant glow\nmutant slow\nmutant flip\n", "harness/out/slow-crate": "1" } }] },
    check: (r, out) => {
      assert.equal(out.status, 0, out.stderr);
      assert.equal(out.stdout, "");
      const events = checkEnd(r, out), mutants = events.filter((e) => e.type === "mutant");
      assert.notEqual(events.at(-1).run, "old");
      assert.deepEqual(mutants.map(({ item, crate, current, total, name, missed, timeouts }) => [item, crate, current, total, name, missed, timeouts]), [
        ["FIRST", "outputs", 1, 1, "crates/outputs/src/lib.rs:1:1: replace field", 0, 0],
        ["FIRST", "rig", 1, 3, "crates/rig/src/lib.rs:1:1: replace glow", 1, 0],
        ["FIRST", "rig", 2, 3, "crates/rig/src/lib.rs:2:1: replace slow", 1, 1],
        ["FIRST", "rig", 3, 3, "crates/rig/src/lib.rs:3:1: replace flip", 1, 1],
      ]);
      assert.match(mutants[1].status, /miss/i);
      assert.match(mutants[2].status, /time/i);
      const { cursor, stale, partial, live, repeat } = JSON.parse(readFileSync(join(r.root, "harness/out/observed.json"), "utf8"));
      for (const quiet of [stale, partial, repeat]) assert.equal(quiet.reason, "timeout");
      assert.equal(live.reason, "progress");
      assert.notEqual(live.cursor, cursor);
      assert.deepEqual(live.event, mutants[1]);
      const calls = r.tuios(), meta = calls.filter(([verb]) => verb === "set-agent-meta");
      assert.ok(meta.every((a) => a[a.indexOf("-w") + 1] === "lead-23"));
      const summaries = meta.flat().filter((a) => a.startsWith("summary="));
      assert.ok(summaries.some((s) => s.includes("outputs") && s.includes("1/1")));
      assert.ok(summaries.some((s) => s.includes("FIRST") && s.includes("rig") && s.includes("3/3") && /miss/i.test(s) && /time/i.test(s)));
      assert.ok(!calls.some(([verb]) => ["set-agent-state", "send-agent-message"].includes(verb)));
      assert.equal(r.calls("write-code"), 1);
      assert.equal(r.calls("change-locked-tests"), 0, "the UI catches the crate miss");
      assert.equal(readFileSync(join(r.root, "harness/out/selection.jsonl"), "utf8"), '["field"]\n["flip","glow","slow"]\n');
      assert.match(readFileSync(join(r.root, "harness/out/FIRST/review-prompt.md"), "utf8"), /replace slow/);
    },
  },
  {
    name: "a test that passes before the write-code step goes back to the test agent",
    items: ["FIRST First workflow."],
    scenario: { "size-item": [one], "write-tests": ["check.mjs", "impl-{ID}"].map((file) => ({ files: { "e2e/workflows/{ID} cue.spec.ts": `${file}\n"@{ID}"` } })), "write-code": [writeCodeStep], review: [pass] },
    check: (r) => { assert.equal(r.calls("write-tests"), 2); assert.equal(r.plan().FIRST, true); },
  },
  {
    name: "a test with no tag of the item goes back to the test agent",
    items: ["FIRST First workflow."],
    scenario: { "size-item": [one], "write-tests": [{ files: { "e2e/workflows/{ID}.spec.ts": 'impl-{ID}\n"@OTHER"' } }, writeTestsStep], "write-code": [writeCodeStep], review: [pass] },
    check: (r) => { assert.equal(r.calls("write-tests"), 2); assert.equal(r.plan().FIRST, true); },
  },
  {
    name: "an item can extend the test of an earlier item",
    items: ["FIRST First workflow.", "SECOND Second workflow."],
    scenario: {
      "size-item": [one],
      "write-tests": [writeTestsStep, { files: { "e2e/workflows/FIRST.spec.ts": 'impl-FIRST\nimpl-SECOND\n"@FIRST" "@SECOND"' } }],
      "write-code": [writeCodeStep],
      review: [pass],
    },
    check: (r) => {
      assert.deepEqual(r.plan(), { FIRST: true, SECOND: true });
      assert.equal(r.calls("write-tests"), 2);
      assert.equal(existsSync(join(r.root, "e2e/workflows/SECOND.spec.ts")), false);
      assert.match(r.git("log --format=%b -2"), /Tests: e2e\/workflows\/FIRST\.spec\.ts/);
      assert.match(readFileSync(join(r.root, "harness/out/SECOND/review-prompt.md"), "utf8"), /The step changed these locked tests of other items: e2e\/workflows\/FIRST\.spec\.ts\. Check that each of them keeps each check\./);
      assert.doesNotMatch(readFileSync(join(r.root, "harness/out/FIRST/review-prompt.md"), "utf8"), /locked tests of other items/);
    },
  },
  // The build agent puts the locked test back as the lock has it: the script formatted the Rust test before the lock.
  ...[["e2e/workflows/{ID}.spec.ts", 'impl-{ID}\n"@{ID}"'], ["e2e/helper.ts", "x"], ["crates/rig/tests/patch.rs", "x", "x\n// formatted\n"]].map(([path, text, locked = text]) => ({
    name: `a build agent that changes ${path} does not pass the gate`,
    items: ["FIRST First workflow."],
    scenario: { "size-item": [one], "write-tests": [{ files: { ...writeTestsStep.files, "e2e/helper.ts": "x", "crates/rig/tests/patch.rs": "x" } }], "write-code": [{ files: { [path]: `check.mjs\n${text}`, "impl-{ID}": "x" } }, { files: { [path]: locked } }], review: [pass] },
    check: (r) => {
      assert.equal(r.calls("write-code"), 2);
      assert.equal(r.calls("review"), 1);
      assert.equal(r.plan().FIRST, true);
      assert.match(readFileSync(join(r.root, "harness/out/FIRST/write-code-prompt.md"), "utf8"), new RegExp(`the locked test ${path.replace("{ID}", "FIRST").replaceAll(".", "\\.")} changed`));
    },
  })),
  {
    name: "a size-item step that changes a file gets the size-item step again",
    items: ["FIRST First workflow."],
    scenario: { "size-item": [{ ...one, files: { "ui/size.ts": "x" } }, { ...one, files: { "ui/size.ts": null } }], "write-tests": [writeTestsStep], "write-code": [writeCodeStep], review: [pass] },
    check: (r) => {
      assert.equal(r.calls("size-item"), 2);
      assert.equal(r.plan().FIRST, true);
      assert.match(readFileSync(join(r.root, "harness/out/FIRST/size-item-prompt.md"), "utf8"), /you changed files outside harness\/out\/: ui\/size\.ts\./);
    },
  },
  {
    name: "an item that does not pass the gate in three tries is blocked and put away, the run goes on, and 2 blocked items stop it",
    items: ["FIRST First workflow.", "SECOND Second workflow."],
    scenario: { "size-item": [one], "write-tests": [writeTestsStep], "write-code": [{}], review: [pass] },
    check: (r, out) => {
      assert.deepEqual(r.plan(), { FIRST: false, SECOND: false });
      assert.equal(r.calls("write-code"), 6);
      assert.equal(r.calls("review"), 0);
      assert.ok(existsSync(join(r.root, "harness/out/FIRST/BLOCKED.md")));
      assert.match(r.git("stash list"), /harness: SECOND blocked[\s\S]*harness: FIRST blocked/);
      assert.equal(r.git("status --porcelain"), "");
      assert.equal(existsSync(join(r.root, "plan/handover")), false, "the orchestrator owns the handover log");
      assert.match(readFileSync(join(r.root, "harness/out/run.log"), "utf8"), /STOP: blocked: FIRST, SECOND/);
      const questions = readFileSync(join(r.root, "harness/out/QUESTIONS.md"), "utf8");
      assert.match(questions, /^# Questions for the owner\n\n## FIRST \(blocked \d{4}-\d\d-\d\d \d\d:\d\d\)\n\n- Facts:\n {2}- Not done after 3 tries\./);
      assert.match(questions, /## SECOND [\s\S]*- Recommendation: none\.[\s\S]*`node harness\/run\.mjs change-locked-tests SECOND`[\s\S]*`node harness\/run\.mjs repair-code SECOND`/);
      assert.equal(out.status, 1);
    },
  },
  {
    name: "an item that is blocked after a review puts its new files away",
    items: ["FIRST First workflow."],
    scenario: { "size-item": [one], "write-tests": [writeTestsStep], "write-code": [writeCodeStep, { answer: { status: "needs_owner", question: "May I change the test?" } }], review: [fail] },
    check: (r) => {
      assert.equal(r.plan().FIRST, false);
      assert.equal(r.git("status --porcelain"), "");
      assert.match(r.git("stash list"), /harness: FIRST blocked/);
      assert.match(r.git("stash show --include-untracked --name-only stash@{0}"), /impl-FIRST/);
    },
  },
  {
    name: "a blocker of the review goes back to the build agent",
    items: ["FIRST First workflow."],
    scenario: { "size-item": [one], "write-tests": [writeTestsStep], "write-code": [writeCodeStep], review: [fail, pass] },
    check: (r) => { assert.equal(r.calls("write-code"), 2); assert.equal(r.plan().FIRST, true); assert.match(r.git("log --format=%b -2"), /Tries: 2/); },
  },
  {
    name: "an agent cannot move an item to done: the script puts plan/ back before it reads it",
    items: ["FIRST First workflow.", "SECOND Second workflow."],
    scenario: { "size-item": [one], "write-tests": [writeTestsStep], "write-code": [writeCodeStep], review: [{ ...pass, tick: "SECOND" }] },
    args: "--once",
    check: (r) => { assert.deepEqual(r.plan(), { FIRST: true, SECOND: false }); assert.equal(r.git("show --format= --name-only origin/main -- plan").includes("SECOND"), false); },
  },
  {
    name: "a large item becomes named slices, and the parent is done with its last slice",
    items: ["FIRST Large workflow. (Q1, M2)"],
    scenario: { "size-item": [{ answer: { slices: [{ name: "THIN", text: "Thin slice." }, { name: "MORE", text: "Second slice." }] } }], "write-tests": [writeTestsStep], "write-code": [writeCodeStep], review: [pass] },
    check: (r) => {
      assert.deepEqual(r.plan(), { FIRST: true, THIN: true, MORE: true });
      assert.equal(readFileSync(join(r.root, "plan/done/01-0010.01-THIN/task.md"), "utf8"), "Thin slice. (Q1, M2)\n");
      assert.equal(r.calls("size-item"), 1);
      assert.equal(r.calls("scout"), 1);
    },
  },
  {
    name: "a slice with a name that is not valid goes back to the size-item agent",
    items: ["FIRST Large workflow.", "SECOND Second workflow."],
    scenario: { "size-item": [{ answer: { slices: [{ name: "SECOND", text: "A." }, { name: "b slice", text: "B." }] } }, { answer: { slices: [{ name: "THIN", text: "A." }, { name: "MORE", text: "B." }] } }], "write-tests": [writeTestsStep], "write-code": [writeCodeStep], review: [pass] },
    args: "--once",
    check: (r) => { assert.equal(r.calls("size-item"), 2); assert.deepEqual(r.plan(), { FIRST: false, THIN: false, MORE: false, SECOND: false }); },
  },
  {
    name: "an item that is not a workflow needs no test",
    items: { Harness: ["TOOL A harness tool."] },
    scenario: { "write-code": [{ files: { tool: "x" } }], review: [pass] },
    check: (r) => { assert.equal(r.calls("write-tests"), 0); assert.equal(r.plan().TOOL, true); },
  },
  {
    name: "the size of an item selects the model, and a second try gets the next size",
    items: ["FIRST First workflow."],
    scenario: { "size-item": [{ answer: { slices: [{ name: "FIRST", text: "one", size: "normal" }] } }], "write-tests": [writeTestsStep], "write-code": [{}, writeCodeStep], review: [pass] },
    check: (r) => {
      assert.equal(r.model("size-item", 1), "opus medium");
      assert.equal(r.model("write-tests", 1), "sonnet xhigh");
      assert.equal(r.model("write-code", 1), "sonnet xhigh");
      assert.equal(r.model("write-code", 2), "opus xhigh");
      assert.equal(r.model("review", 1), "opus high");
      assert.equal(r.plan().FIRST, true);
    },
  },
  {
    name: "an agent that needs the owner stops the item",
    items: ["FIRST First workflow."],
    // A directory at the event path makes the display unavailable. The script must still record the block.
    files: { "harness/out/events.jsonl/not-writable": "1" },
    scenario: { "size-item": [one], "write-tests": [{ answer: { status: "needs_owner", question: "Which colour?", recommendation: "Red, as the rig gives." } }] },
    check: (r) => {
      assert.equal(r.plan().FIRST, false);
      assert.match(readFileSync(join(r.root, "harness/out/FIRST/BLOCKED.md"), "utf8"), /Which colour\?/);
      assert.match(readFileSync(join(r.root, "harness/out/QUESTIONS.md"), "utf8"), /- Question: Which colour\?\n- Recommendation: Red, as the rig gives\./);
    },
  },
  {
    name: "Freehand: build-plan runs each step in its own process pane and pushes the item",
    items: ["FIRST First workflow."],
    env: freehand,
    files: { "../stub/pane-build.json": JSON.stringify({ state: "idle", harness_id: "claude-code" }), "harness/out/panes.json": JSON.stringify({ build: "id-build" }) },
    scenario: { "size-item": [{ answer: { slices: [{ name: "ONE", text: "one", size: "normal" }] } }], "write-tests": [writeTestsStep], "write-code": [writeCodeStep], review: [pass] },
    args: "build-plan --panes tuios --once",
    check: (r, out) => {
      assert.equal(out.status, 0, out.stderr || out.stdout);
      assert.equal(r.plan().FIRST, true);
      assert.equal(r.git("rev-parse HEAD"), r.git("rev-parse origin/main"));
      checkEnd(r, out);
      const calls = r.tuios(), steps = [["scout", "xhigh"], ["size-item", "medium"], ["write-tests", "xhigh"], ["write-code", "xhigh"], ["review", "high"]];
      assert.deepEqual(calls.filter((a) => ["start-agent", "send-text", "send-keys", "respond", "capture-pane"].includes(a[0])), []);
      const actions = calls.filter((a) => ["new-window", "set-window", "wait-for", "close-window"].includes(a[0]));
      assert.deepEqual(actions.map((a) => a[0]), steps.flatMap(() => ["new-window", "set-window", "wait-for", "close-window"]));
      const { timeoutMinutes } = JSON.parse(readFileSync(join(r.root, "harness/config.json"), "utf8"));
      for (const [i, [role, effort]] of steps.entries()) {
        const [start, minimize, wait, close] = actions.slice(4 * i), id = `id-process-${i + 1}`;
        for (const flag of ["--no-focus", "--keep-open", "--print-id", "--"]) assert.ok(start.includes(flag), `${role}: ${flag}`);
        const job = readFileSync(join(r.root, `../stub/job-${i + 1}`), "utf8");
        for (const value of [freehand.HARNESS_FREEHAND_MODEL, freehand.HARNESS_ORCHESTRATOR, effort, `harness/out/FIRST/${role}-prompt.md`, `harness/out/FIRST/${role}-answer.json`]) assert.ok(job.includes(value), `${role}: ${value}`);
        assert.match(job, new RegExp(`(^|[="' ])${role}(["' ]|$)`));
        assert.ok(minimize.includes(id) && minimize.includes("--minimize"));
        assert.ok(wait[1] === "window-exit" && wait.includes(id) && wait.includes("--json"));
        assert.equal(Number(wait[wait.indexOf("--timeout") + 1]), timeoutMinutes[role] * 60_000);
        assert.ok(close.includes(id));
        assert.equal(r.calls(role), 1);
      }
    },
  },
  {
    name: "Freehand: a test worker cannot supply a shell command as proof",
    items: ["FIRST First workflow."],
    env: freehand,
    scenario: { "size-item": [{ answer: { slices: [{ name: "ONE", text: "one", size: "normal" }] } }],
      "write-tests": [{ answer: { status: "done", proof: ": > harness/out/worker-proof" } }] },
    args: "build-plan --panes tuios --once",
    check: (r, out) => {
      assert.ok(r.calls("write-tests") > 0);
      assert.equal(existsSync(join(r.root, "harness/out/worker-proof")), false, "the script must not run the worker's proof");
      assert.equal(out.status, 4, out.stderr || out.stdout);
    },
  },
  ...[
    { name: "TUIOS refuses the start", refused: true, files: { "../stub/refuse-start": "new-window refused" } },
    { name: "the provider exits with an error after a valid answer", exit: "1" },
    { name: "TUIOS gives no exit status", exit: "unknown" },
    { name: "the wait times out", exit: "timeout" },
    { name: "the wait times out and the Freehand pane cannot close", exit: "timeout", resume: true,
      files: { "../stub/process-exit": "timeout", "../stub/no-close": "1" } },
    { name: "the pane disappears before restart and leaves a stale answer", exit: "timeout", gone: true,
      files: { "../stub/process-exit": "timeout", "../stub/no-close": "1" } },
    { name: "only a stale answer exists", step: { silent: true }, files: { "harness/out/FIRST/scout-answer.json": JSON.stringify({ status: "done" }) } },
    { name: "the answer is not JSON", step: { silent: true, files: { "harness/out/{ID}/scout-answer.json": "{" } } },
    { name: "the answer has no scout status", step: pass },
  ].map((c) => ({
    name: `Freehand: build-plan wakes without a retry or a Claude call when ${c.name}`,
    items: ["FIRST First workflow."],
    env: { ...freehand, HARNESS_ORCHESTRATOR: undefined, TUIOS_PANE_ID: "invoking-pane" },
    files: c.files ?? (c.exit ? { "../stub/process-exit": c.exit } : {}),
    scenario: { scout: [c.step ?? {}] },
    args: "build-plan --panes tuios --once",
    check: (r, out) => {
      assert.equal(out.status, 4, out.stderr || out.stdout);
      const wake = JSON.parse(readFileSync(join(r.root, "harness/out/wake.json"), "utf8"));
      assert.ok(wake.why);
      assert.equal(wake.receipt.phase, "scout");
      assert.deepEqual(r.step("status").active, { id: "FIRST", phase: "scout", attempt: 1 });
      const calls = r.tuios();
      assert.deepEqual(calls.filter((a) => ["new-window", "start-agent", "capture-pane", "send-text", "respond"].includes(a[0])).map((a) => a[0]), ["new-window"]);
      assert.equal(r.calls("scout"), c.refused || c.exit === "timeout" ? 0 : 1);
      if (!c.refused) assert.match(readFileSync(join(r.root, "../stub/job-1"), "utf8"), /invoking-pane/);
      const closed = calls.filter((a) => a[0] === "close-window");
      for (const close of closed) assert.ok(!c.refused && close.includes("id-process-1"));
      if (c.exit === "timeout") {
        if (c.resume) {
          for (const command of ["do-step --panes", "do-step"]) assert.ok(r.step(command, { HARNESS_FREEHAND_MODEL: undefined }).why, `${command} must refuse a backend switch while the pane runs`);
          assert.equal(r.calls("scout"), 0);
          r.file("../stub/no-close", null);
        }
        r.file("../stub/process-exit", null);
        if (c.gone) {
          r.file("../stub/no-close", null);
          r.file("../stub/pane-process-1.json", null);
          const answer = "harness/out/FIRST/scout-answer.json";
          r.file(answer, JSON.stringify({ status: "done", notes: "stale" }));
          r.file("../stub/no-list", "1");
          assert.ok(r.step("do-step --panes").why, "a failed listing cannot prove the old pane is gone");
          assert.equal(r.tuios().filter((a) => a[0] === "new-window").length, 1);
          r.file("../stub/no-list", null);
          const before = r.tuios().length, retry = r.step("do-step --panes");
          if (retry.why) assert.equal(r.step("do-step --panes").why, null);
          const calls = r.tuios().slice(before);
          assert.ok(calls.some((a) => a[0] === "list-windows" && a.includes("--json")));
          assert.equal(calls.filter((a) => a[0] === "new-window").length, 1);
          assert.equal(r.calls("scout"), 1);
          return assert.deepEqual(JSON.parse(readFileSync(join(r.root, answer), "utf8")), { status: "done" });
        }
        assert.equal(r.step("do-step --panes").why, null);
        const starts = r.tuios().filter((a) => a[0] === "new-window" || a[0] === "start-agent");
        assert.equal(starts.length, closed.length && !c.resume ? 2 : 1, "a retry must not start a second worker while the first pane still runs");
        assert.equal(r.calls("scout"), 1);
        if (c.resume) assert.equal(r.step("check-answer").phase, "size-item");
      }
    },
  })),
  {
    name: "build-plan with panes goes from scout to a commit, with a BYPASS line for each receipt, answers \"Switch model?\" in the warm pane, minimizes each pane right after its start, and logs a pane that stays visible",
    items: ["FIRST First workflow."],
    scenario: { "size-item": [{ ...one, files: { "../stub/visible": "check" } }], "write-tests": [writeTestsStep],
      "write-code": [{ files: { "../stub/ask": "Switch model? Switching to Opus 5.5 means the full history gets re-read. 1. Yes, switch to Opus 5.5 2. No, go back" } }, writeCodeStep], review: [pass] },
    args: "build-plan --panes tuios --once",
    check: (r, out) => {
      assert.equal(out.status, 0, out.stderr);
      assert.equal(r.plan().FIRST, true);
      const runLog = readFileSync(join(r.root, "harness/out/run.log"), "utf8");
      const bypasses = runLog.match(/BYPASS FIRST /g).length;
      assert.match(runLog, /BYPASS FIRST scout 1: start the scout pane/);
      assert.match(runLog, /BYPASS FIRST write-code 2: type the repair text into the warm pane build/);
      assert.match(r.git("log --format=%b -1"), new RegExp(`bypasses ${bypasses}$`, "m"), "the commit counts each BYPASS line of the run");
      const typed = r.tuios();
      assert.ok(typed.some((a) => a[0] === "start-agent" && a.includes("HARNESS_ROLE=write-code") && a.includes("claude-sonnet-5-5")), "a fresh build pane with its role and model");
      assert.ok(typed.some((a) => a[0] === "send-text" && a.at(-1) === "/model claude-opus-5-5"), "the warm retry runs the model of the step");
      assert.deepEqual(typed.filter((a) => a[0] === "respond"), [["respond", "-s", "bossylights", "-w", "id-build", "--prompt-id", "p1", "choose", "1", "--json"]], "the script answers Yes to \"Switch model?\"");
      assert.match(runLog, /the pane check stays visible: set-window --minimize gives an error: the pane cannot be minimized/);
      const scout = typed.find((a) => a[0] === "start-agent" && a[1] === "copilot");
      assert.equal(scout[scout.indexOf("task") - 1], "--deny-tool", "the scout pane starts no agents");
      const starts = typed.flatMap((a, i) => (a[0] === "start-agent" ? [[a[a.indexOf("--name") + 1], typed[i + 1]]] : []));
      assert.deepEqual(starts.map(([, next]) => next), starts.map(([name]) => ["set-window", "-s", "bossylights", "-w", `id-${name}`, "--minimize", "--json"]), "each pane is minimized right after its start");
      assert.deepEqual([...new Set(starts.map(([name]) => name))].sort(), ["build", "check", "scout", "test"]);
    },
  },
  ...[
    { name: "a pane that shows no confirmation of /model", scenario: { "write-code": [{ files: { "../stub/mute": "/model" } }, writeCodeStep] }, cause: 'no "Set model to" in 15 s' },
    { name: "a pane that shows no confirmation of /effort", scenario: { "write-code": [{ files: { "../stub/mute": "/effort" } }, writeCodeStep] }, cause: 'no "Set effort level to xhigh" in 15 s' },
    { name: "a pane with no state", scenario: { "write-code": [writeCodeStep], review: [{ ...fail, files: { "../stub/gone": "build" } }, pass] }, cause: "tuios get-agent-state gives an error" },
    { name: "a pane that asks another question after /model", scenario: { "write-code": [{ files: { "../stub/ask": "Allow the command?" } }, writeCodeStep] }, cause: 'no "Set model to" in 15 s' },
  ].map((c) => ({
    name: `${c.name} starts fresh for the next try, and run.log gives the cause`,
    items: ["FIRST First workflow."],
    scenario: { "size-item": [one], "write-tests": [writeTestsStep], review: [pass], ...c.scenario },
    args: "build-plan --panes tuios --once",
    check: (r, out) => {
      assert.equal(out.status, 0, out.stderr);
      assert.equal(r.plan().FIRST, true);
      const runLog = readFileSync(join(r.root, "harness/out/run.log"), "utf8");
      assert.ok(runLog.includes("BYPASS FIRST write-code 1: start the pane build fresh (cause: the step is fresh);"), runLog);
      assert.ok(runLog.includes(`BYPASS FIRST write-code 2: start the pane build fresh (cause: ${c.cause});`), runLog);
      assert.deepEqual(r.tuios().filter((a) => a[0] === "respond"), [], "the script answers no question");
    },
  })),
  ...[
    { name: "a build pane that stops with no answer gets one nudge, and then writes its answer", phase: "write-code", pane: "build", status: 0, stops: 1,
      scenario: { "write-code": [{ silent: true, files: { "../transcripts/build.jsonl": claudeStop } }, writeCodeStep] }, reason: "assistant, tool calls that did not run: Grep, Read" },
    { name: "a scout pane that stops again after the nudge wakes the orchestrator", phase: "scout", pane: "scout", status: 4, stops: 2,
      scenario: { scout: [{ silent: true, files: { "../copilot/{ID}/events.jsonl": copilotStop } }, { silent: true }] }, reason: "assistant.turn_end, tool calls that did not run: grep, view" },
    { name: "a build pane that works again in the wait of 15 minutes gets no nudge, and then writes its answer", phase: "write-code", pane: "build", status: 0, stops: 0,
      scenario: { "write-code": [{ silent: true, after: "work" }, writeCodeStep] } },
    { name: "a build pane that its worker renames keeps its job: the script finds the pane by its id", phase: "write-code", pane: "build", status: 0, stops: 0,
      scenario: { "write-code": [{ silent: true, after: "work", files: { "../stub/renamed": "build" } }, writeCodeStep] } },
  ].map((c) => ({
    name: `${c.name}, and run.log gives the reason of each stop from the transcript`,
    items: ["FIRST First workflow."],
    scenario: { "size-item": [one], "write-tests": [writeTestsStep], "write-code": [writeCodeStep], review: [pass], ...c.scenario },
    args: "build-plan --panes tuios --once",
    check: (r, out) => {
      assert.equal(out.status, c.status, out.stderr);
      const runLog = readFileSync(join(r.root, "harness/out/run.log"), "utf8");
      const stops = runLog.split("\n").filter((line) => line.includes(`FIRST ${c.phase} 1: stop with no answer: `));
      assert.deepEqual(stops.map((line) => line.split(": stop with no answer: ")[1]), Array(c.stops).fill(`last event 2999-01-01T00:02:00Z ${c.reason}`), runLog);
      const nudges = r.tuios().filter((a) => a[0] === "send-text" && a.at(-1).startsWith("Your turn ended"));
      assert.deepEqual(nudges.map((a) => a.at(-1)), c.stops ? [`Your turn ended before you wrote your answer. Continue the job of \`harness/out/FIRST/${c.phase}-prompt.md\`, write the answer file that it names, then stop. Do the actions with tool calls. Do not end your turn until the answer file exists.`] : []);
      assert.equal(new RegExp(`BYPASS FIRST ${c.phase} 1: type the nudge into the pane ${c.pane};`).test(runLog), c.stops > 0);
      const timeouts = (until) => r.tuios().filter((a) => a[0] === "wait-for" && a[1] === "agent-state" && a.includes(`id-${c.pane}`) && a.includes(until)).map((a) => Number(a[a.indexOf("--timeout") + 1]));
      assert.ok(timeouts("idle,done,needs_input").every((t) => t <= 5 * 60_000), `the wait for the answer looks at the pane each 5 minutes: ${timeouts("idle,done,needs_input")}`);
      assert.ok(timeouts("working").includes(15 * 60_000), `the wait for work after a stop is 15 minutes: ${timeouts("working")}`);
      if (c.status === 4) assert.equal(JSON.parse(readFileSync(join(r.root, "harness/out/wake.json"), "utf8")).why, `the pane ${c.pane} stopped again with no answer after the nudge`);
      else assert.equal(r.plan().FIRST, true);
    },
  })),
  {
    name: "a scout that passes 300k tokens of context keeps its pane: the next scout step types into the same pane",
    items: ["FIRST First workflow.", "SECOND Second workflow."],
    scenario: {
      scout: [{ files: { "../copilot/{ID}/events.jsonl": longScout } }, { files: { "../copilot/{ID}/events.jsonl": longScout } }],
      "size-item": [one], "write-tests": [writeTestsStep], "write-code": [writeCodeStep], review: [pass],
    },
    args: "build-plan --panes tuios",
    check: (r) => {
      assert.deepEqual(r.plan(), { FIRST: true, SECOND: true });
      assert.doesNotMatch(readFileSync(join(r.root, "harness/out/FIRST/scout-prompt.md"), "utf8"), /your context passed/);
      const scoutPane = r.tuios().filter((a) => (a[0] === "start-agent" && a[1] === "copilot") || (a[0] === "close-window" && a.at(-1) === "id-scout")).map((a) => a[0]);
      assert.deepEqual(scoutPane, ["start-agent"]);
      assert.equal(r.calls("scout"), 2);
    },
  },
  ...[
    { from: "its text", items: { Harness: ["CRATE A change in a crate. Proof: `test -f impl-CRATE && test -f crates/x/oracle/data`"] }, answer: {} },
    { from: "the answer of its test agent", items: { Workflows: ["CRATE A change in a crate that no UI path reaches."] }, answer: { answer: { status: "done", proof: "test -f impl-CRATE && test -f crates/x/oracle/data" } } },
  ].map((c) => ({
    name: `an item with a proof from ${c.from} gets a module test from the test agent, needs no workflow test, the gate runs the proof, and its task.md keeps the proof`,
    items: c.items,
    scenario: { "size-item": [one], "write-tests": [{ files: { "crates/x/tests/t.rs": "x", "crates/x/oracle/data": "x" }, ...c.answer }], "write-code": [writeCodeStep], review: [pass] },
    args: "--once",
    check: (r, out) => {
      assert.equal(out.status, 0, out.stderr);
      assert.equal(r.plan().CRATE, true);
      assert.equal(r.calls("write-tests"), 1, "the proof failed before the code");
      assert.ok(JSON.parse(readFileSync(join(r.root, "harness/locks.json"), "utf8"))["crates/x/oracle/data"], "the test data is locked");
      assert.match(readFileSync(join(r.root, planItems(r.root).find((it) => it.id === "CRATE").dir, "task.md"), "utf8"), /Proof: `test -f impl-CRATE && test -f crates\/x\/oracle\/data`/);
    },
  })),
  {
    name: "a pane whose program shows an error wakes the orchestrator with the text of the screen",
    items: ["FIRST First workflow."],
    files: { "../stub/pane-scout.json": JSON.stringify({ state: "working", program_status: [{ app: "copilot", state: "error" }], screen: "│ ✗ The model declined this request. │" }) },
    scenario: {},
    args: "build-plan --panes tuios",
    check: (r, out) => {
      assert.equal(out.status, 4);
      assert.equal(JSON.parse(readFileSync(join(r.root, "harness/out/wake.json"), "utf8")).why, "the pane scout shows an error: ✗ The model declined this request.");
    },
  },
  {
    name: "a pane with no answer in the time limit of its phase wakes the orchestrator, and run.log and the wake reason say that the pane still works",
    items: ["FIRST First workflow."],
    config: { timeoutMinutes: { scout: 0.02 } },
    scenario: { scout: [{ silent: true, state: "working" }] },
    args: "build-plan --panes tuios",
    check: (r, out) => {
      assert.equal(out.status, 4);
      assert.equal(JSON.parse(readFileSync(join(r.root, "harness/out/wake.json"), "utf8")).why, "no answer from the pane scout after 0.02 minutes, and the pane still works");
      const runLog = readFileSync(join(r.root, "harness/out/run.log"), "utf8");
      assert.match(runLog, /FIRST scout 1: no answer after 0\.02 minutes, and the pane scout still works$/m);
      assert.doesNotMatch(runLog, /stop with no answer/);
    },
  },
  {
    name: "a blocked item ends build-plan with exit code 4 and the receipt in wake.json",
    items: ["FIRST First workflow."],
    env: { HARNESS_ORCHESTRATOR: undefined, TUIOS_PANE_ID: "caller" },
    scenario: { "size-item": [one], "write-tests": [{ answer: { status: "needs_owner", question: "Which colour?" } }] },
    args: "build-plan --panes tuios",
    check: (r, out) => {
      assert.equal(out.status, 4);
      const wake = JSON.parse(readFileSync(join(r.root, "harness/out/wake.json"), "utf8"));
      assert.equal(wake.why, "blocked");
      assert.match(wake.receipt.why, /Which colour\?/);
      assert.match(checkEnd(r, out).at(-1).why, /blocked/);
      assert.ok(!r.tuios().some(([verb]) => verb === "set-agent-meta"), "the caller is not an explicit lead");
    },
  },
  {
    name: "a pane that tuios refuses to start ends build-plan with exit code 4, and run.log and wake.json give the reason of tuios",
    items: ["FIRST First workflow."],
    files: { "../stub/refuse-start": "start-agent is refused: the new agent asks for a wider permission mode.\nNothing was started." },
    scenario: {},
    args: "build-plan --panes tuios",
    check: (r, out) => {
      assert.equal(out.status, 4);
      assert.equal(JSON.parse(readFileSync(join(r.root, "harness/out/wake.json"), "utf8")).why, "the pane scout does not start: start-agent is refused: the new agent asks for a wider permission mode.");
      assert.match(readFileSync(join(r.root, "harness/out/run.log"), "utf8"), /the pane scout does not start: start-agent is refused: .*\nNothing was started\./);
    },
  },
  ...[
    { name: "a worker pane that works on the job of the step gets no second job: build-plan waits for its answer", pane: { state: "working", finish: "harness/out/FIRST/scout-answer.json" }, log: "the pane scout works on the job already: wait for its answer" },
    { name: "a worker that answered while no build-plan ran keeps its answer: build-plan checks it", answer: true, log: "the answer of the pane scout is there already: check it" },
  ].map((c) => ({
    name: c.name,
    items: ["FIRST First workflow."],
    files: { "../stub/pane-scout.json": JSON.stringify(c.pane ?? { state: "idle" }), "harness/out/FIRST/scout.md": "- works", ...(c.answer ? { "harness/out/FIRST/scout-answer.json": JSON.stringify({ status: "done" }) } : {}) },
    scenario: { "size-item": [one], "write-tests": [writeTestsStep], "write-code": [writeCodeStep], review: [pass] },
    args: "build-plan --panes tuios --once",
    check: (r, out) => {
      assert.equal(out.status, 0, out.stdout);
      assert.deepEqual(r.tuios().filter((a) => a[0] === "send-text" && a.includes("scout")), [], "no text typed into the scout pane");
      assert.match(readFileSync(join(r.root, "harness/out/run.log"), "utf8"), new RegExp(`BYPASS FIRST scout 1: ${c.log}`));
      assert.equal(r.plan().FIRST, true);
    },
  })),
  {
    name: "run.log and wake.json give the local date and time with the offset of the zone",
    items: ["FIRST First workflow."],
    scenario: { "size-item": [one], "write-tests": [{ answer: { status: "needs_owner", question: "Which colour?" } }] },
    args: "build-plan --panes tuios",
    check: (r) => {
      const runLog = readFileSync(join(r.root, "harness/out/run.log"), "utf8").trim().split("\n"), wake = JSON.parse(readFileSync(join(r.root, "harness/out/wake.json"), "utf8"));
      for (const [path, time] of [["harness/out/run.log", runLog.at(-1).slice(0, 25)], ["harness/out/wake.json", wake.at]]) {
        assert.match(time, /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d[+-]\d\d:\d\d$/, path);
        assert.ok(Math.abs(Date.parse(time.replace(" ", "T")) - statSync(join(r.root, path)).mtimeMs) < 2000, `${path}: ${time} is the time of the write`);
      }
      for (const line of runLog) assert.match(line, /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d[+-]\d\d:\d\d \S/);
    },
  },
  ...[
    { name: "needs_input in a pane", step: { state: "needs_input" } },
    { name: "needs_input in the wait of 15 minutes for work gives no nudge to the pane and", step: { silent: true, after: "needs_input" } },
  ].map((c) => ({
    name: `${c.name} ends build-plan with exit code 4`,
    items: ["FIRST First workflow."],
    scenario: { "size-item": [one], "write-tests": [writeTestsStep], "write-code": [c.step] },
    args: "build-plan --panes tuios",
    check: (r, out) => {
      assert.equal(out.status, 4);
      const wake = JSON.parse(readFileSync(join(r.root, "harness/out/wake.json"), "utf8"));
      assert.match(wake.why, /^needs_input in the pane build: .*Allow the command\?/);
      assert.equal(wake.receipt.phase, "write-code");
      assert.ok(existsSync(join(r.root, "harness/out/state.json")), "the step stays active");
      assert.deepEqual(r.tuios().filter((a) => a[0] === "send-text" && a.at(-1).startsWith("Your turn ended")), [], "no nudge");
    },
  })),
  {
    name: "the size-item, write-code and review steps get the design rule of the axiomatic summary",
    items: ["FIRST First workflow."],
    scenario: { "size-item": [one], "write-tests": [writeTestsStep], "write-code": [writeCodeStep], review: [pass] },
    check: (r) => {
      for (const phase of ["size-item", "write-code", "review"]) {
        const prompt = readFileSync(join(r.root, `harness/out/FIRST/${phase}-prompt.md`), "utf8");
        assert.match(prompt, /`harness\/out\/axiomatic\/SUMMARY\.md`/, phase);
        assert.match(prompt, /coupling above the diagonal/, phase);
      }
    },
  },
  {
    name: "the prompt of each step and of the scout has the rule of one checkout",
    items: ["FIRST First workflow."],
    scenario: { "size-item": [one], "write-tests": [writeTestsStep], "write-code": [writeCodeStep], review: [pass] },
    check: (r) => {
      for (const phase of ["scout", "size-item", "write-tests", "write-code", "review"]) {
        const prompt = readFileSync(join(r.root, `harness/out/FIRST/${phase}-prompt.md`), "utf8");
        assert.match(prompt, /Make no worktree, no branch, no copy of the repository, no copy of a file to read, and no target folder \(`CARGO_TARGET_DIR`\)/, phase);
        assert.match(prompt, /write only in `harness\/out\/` and in the shared `target\/`/, phase);
      }
    },
  },
  ...[
    ["e2e/workflows/{ID}.spec.ts", "await page.waitForTimeout(100);"],
    ["e2e/helper.ts", "await new Promise((later) => setTimeout(later, 20));"],
    ["e2e/helper.ts", "const start = Date.now() + performance.now();"],
    ["e2e/helper.ts", "expect(frames().length).toBe(10);"],
    ["crates/rig/tests/patch.rs", "let start = Instant::now();"],
    ["crates/rig/tests/patch.rs", "std::thread::sleep(WAIT);"],
    ["crates/rig/tests/patch.rs", "assert_eq!(frames.len(), 10);"],
    ["e2e/helper.ts", 'const env = { ...process.env, CARGO_TARGET_DIR: "target/own" };'],
    ["e2e/workflows/{ID}.spec.ts", 'const child = spawn("cargo", ["test", "-p", "engine-server"]);'],
    ["e2e/workflows/{ID}.spec.ts", "await expect(go).toBeVisible({ timeout: 5000 });"],
    ["e2e/helper.ts", "const now = new Date();"],
    ["crates/rig/tests/patch.rs", "let frame = rx.recv_timeout(WAIT).unwrap();"],
    ["crates/rig/tests/patch.rs", "tokio::time::timeout(WAIT, run()).await.unwrap();"],
    ["crates/rig/tests/patch.rs", "assert!(start.elapsed() < WAIT);"],
  ].map(([path, line]) => ({
    name: `a write-tests step that adds "${line}" to ${path} gets the write-tests step again`,
    items: ["FIRST First workflow."],
    scenario: { "size-item": [one], "write-tests": [{ files: { ...writeTestsStep.files, [path]: `${path.endsWith(".spec.ts") ? 'impl-{ID}\n"@{ID}"\n' : ""}${line}\n` } }, { files: { [path]: null, ...writeTestsStep.files } }], "write-code": [writeCodeStep], review: [pass] },
    check: (r) => {
      assert.equal(r.calls("write-tests"), 2);
      assert.equal(r.plan().FIRST, true);
      const test = readFileSync(join(r.root, "harness/out/FIRST/write-tests-prompt.md"), "utf8"), review = readFileSync(join(r.root, "harness/out/FIRST/review-prompt.md"), "utf8");
      assert.ok(test.includes(`- ${path.replace("{ID}", "FIRST")}: ${line}`), "the refusal names the line");
      for (const prompt of [test, review]) assert.match(prompt, /- a poll with a deadline\n.*\n.*\n- a fixed number that no requirement gives\nUse the virtual clock/);
    },
  })),
  ...[
    { name: "adds a check of the repair that fails before the change", tests: [{ files: { ...writeTestsStep.files, "e2e/helper.ts": "expect(level).toBe(255);\nexpect(level).toBe(0);\n" } }] },
    { name: "adds only the tag to a test that passes now", tests: [{ files: { "e2e/workflows/{ID}.spec.ts": 'check.mjs\n"@{ID}"' } }] },
    { name: "changes an existing check, gets the write-tests step again, and then", tests: [{ files: { ...writeTestsStep.files, "e2e/helper.ts": "expect(level).toBe(0);\n" } }, { files: { "e2e/helper.ts": "expect(level).toBe(255);\n" } }],
      why: /ERROR: this item keeps the behavior: its tests only add checks and tags\. These removed lines change or remove an existing check:\n- e2e\/helper\.ts: expect\(level\)\.toBe\(255\);\nPut them back/ },
  ].map((c) => ({
    name: `a re-implementation whose write-tests step ${c.name} takes the normal path, and its gate also runs the Rust tests`,
    items: ["REWORK Keep the behavior. (re-implementation)"],
    files: { "e2e/helper.ts": "expect(level).toBe(255);\n" },
    scenario: { "size-item": [one], "write-tests": c.tests, "write-code": [writeCodeStep], review: [pass] },
    check: (r, out) => {
      assert.equal(out.status, 0, out.stderr);
      assert.deepEqual(r.plan(), { REWORK: true });
      assert.deepEqual(["scout", "size-item", "write-tests", "write-code", "review"].map((role) => r.calls(role)), [1, 1, c.tests.length, 1, 1]);
      assert.match(r.git("log --format=%b -1"), /^Tests: e2e\/workflows\/REWORK\.spec\.ts\.$/m, "the gate needs a test with its tag");
      assert.ok(existsSync(join(r.root, "harness/out/rust-ran")), "the gate runs the Rust tests");
      assert.match(readFileSync(join(r.root, "harness/out/REWORK/review-prompt.md"), "utf8"), /re-implementation: it keeps the behavior\. Its write-tests step only added checks and tags, and its write-code step changed no test\. Blocker 3 applies/);
      if (c.why) assert.match(readFileSync(join(r.root, "harness/out/REWORK/write-tests-prompt.md"), "utf8"), c.why);
    },
  })),
  {
    name: "a test item goes from scout to write-tests and review, and its gate runs each changed Rust test target once in the shared target folder",
    items: ["SPECS Move the Rust checks. (test item)"],
    scenario: { "write-tests": [{ files: { "crates/rig/tests/patch.rs": "x", "crates/rig/tests/show/main.rs": "x", "crates/looks/tests/common/mod.rs": "x", "e2e/workflows/first.spec.ts": "check.mjs", "decisions/fx.md": "- A test decision. (A 156)\n" } }], review: [pass] },
    check: (r, out) => {
      assert.equal(out.status, 0, out.stderr);
      assert.deepEqual(r.plan(), { SPECS: true });
      assert.deepEqual(["scout", "size-item", "write-tests", "write-code", "review"].map((role) => r.calls(role)), [1, 0, 1, 0, 1]);
      const runs = readFileSync(join(r.root, "harness/out/rust-ran"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
      const target = join(realpathSync(r.root), "target");
      assert.deepEqual(runs, [{ args: "crates/looks --tests", target }, { args: "crates/rig --test patch --test show", target }]);
      assert.equal(r.git("show HEAD:crates/rig/tests/patch.rs"), "x\n// formatted", "the script formats each changed Rust test before it locks it");
      assert.equal(r.git("show HEAD:e2e/workflows/first.spec.ts"), "check.mjs", "the script formats only the Rust tests");
      assert.match(readFileSync(join(r.root, "harness/out/SPECS/review-prompt.md"), "utf8"), /The item is a test item: it changes tests and not the product/);
    },
  },
  {
    name: "a test item that changes the product or test tooling that its text does not name gets the write-tests step again, and it keeps the test tooling that its text names",
    items: ["SPECS Move the Rust checks. `scripts/e2e-run.mjs:12` gets a flag. (test item)"],
    scenario: { "write-tests": [{ files: { "crates/rig/tests/patch.rs": "x", "crates/rig/src/lib.rs": "x", "scripts/e2e-run.mjs": "x", "scripts/check-timing.mjs": "x" } }, { files: { "crates/rig/src/lib.rs": null, "scripts/check-timing.mjs": null } }], review: [pass] },
    check: (r) => {
      assert.equal(r.calls("write-tests"), 2);
      assert.equal(r.plan().SPECS, true);
      assert.match(readFileSync(join(r.root, "harness/out/SPECS/write-tests-prompt.md"), "utf8"), /a test item: it changes tests and not the product\. Put these files back as they were: crates\/rig\/src\/lib\.rs, scripts\/check-timing\.mjs\./);
      assert.match(r.git("show --name-only --format= HEAD"), /^scripts\/e2e-run\.mjs$/m);
    },
  },
  ...[
    { name: "a Rust test that fails in the gate", scenario: { "write-tests": [{ files: { "crates/rig/tests/patch.rs": "x", "harness/out/broken": "x" } }, { files: { "harness/out/broken": null } }], review: [pass] }, why: /ERROR: a command of the full test run failed: node rust\.mjs crates\/rig --test patch/ },
    { name: "a blocker of the review", scenario: { "write-tests": [{ files: { "crates/rig/tests/patch.rs": "x" } }], review: [fail, pass] }, why: /The review found blockers\. Repair each one\.\n- impl: The value is fixed\./ },
  ].map((c) => ({
    name: `${c.name} of a test item goes back to the warm test agent, not to a build agent`,
    items: ["SPECS Move the Rust checks. (test item)"],
    scenario: c.scenario,
    args: "build-plan --panes tuios --once",
    check: (r, out) => {
      assert.equal(out.status, 0, out.stderr);
      assert.equal(r.plan().SPECS, true);
      assert.equal(r.calls("write-code"), 0);
      assert.equal(r.calls("write-tests"), 2);
      assert.match(readFileSync(join(r.root, "harness/out/SPECS/write-tests-prompt.md"), "utf8"), c.why);
      assert.match(readFileSync(join(r.root, "harness/out/run.log"), "utf8"), /BYPASS SPECS write-tests 2: type the repair text into the warm pane test/);
    },
  })),
  ...["e2e/workflows/first.spec.ts", "crates/rig/tests/patch.rs", "harness/locks.json", "playwright.config.ts"].map((path) => ({
    name: `a re-implementation that changes ${path} gets the write-code step again`,
    items: ["REWORK Keep the behavior. (re-implementation)"],
    scenario: { "size-item": [one], "write-tests": [writeTestsStep], "write-code": [{ files: { [path]: "x" } }, { files: { ...(path === "harness/locks.json" ? {} : { [path]: null }), ...writeCodeStep.files } }], review: [pass] },
    check: (r) => {
      assert.equal(r.calls("write-code"), 2);
      assert.equal(r.plan().REWORK, true);
      assert.match(readFileSync(join(r.root, "harness/out/REWORK/write-code-prompt.md"), "utf8"), new RegExp(`must not change a test: ${path.replaceAll(".", "\\.")}`));
    },
  })),
  ...[
    { name: "a Rust test that fails", scenario: { "write-code": [{ files: { broken: "x" } }] }, why: /A test fails, and this item must keep the behavior/ },
    { name: "a test_wrong answer", scenario: { "write-code": [{ answer: { status: "test_wrong", tests: ["e2e/workflows/first.spec.ts"], reason: "The name changed." } }] }, why: /a locked test is wrong, and this item changes no test\. The owner decides\./ },
    { name: "a review blocker in a test", scenario: { "write-code": [writeCodeStep], review: [{ answer: { verdict: "fail", findings: [{ severity: "blocker", file: "e2e/workflows/first.spec.ts", text: "The check is weak." }] } }] }, why: /blockers in a test, and this item changes no test/ },
  ].map((c) => ({
    name: `${c.name} blocks a re-implementation for the owner, and change-locked-tests is refused`,
    items: ["REWORK Keep the behavior. (re-implementation)"],
    scenario: { "size-item": [one], "write-tests": [writeTestsStep], ...c.scenario },
    check: (r, out) => {
      assert.equal(out.status, 1);
      assert.equal(r.calls("write-code"), 1);
      assert.equal(r.calls("change-locked-tests"), 0);
      assert.match(readFileSync(join(r.root, "harness/out/REWORK/BLOCKED.md"), "utf8"), c.why);
      assert.match(readFileSync(join(r.root, "harness/out/QUESTIONS.md"), "utf8"), /the mark "\(re-implementation\)" goes from the item text, then `node harness\/run\.mjs retry-from-zero REWORK`\. The item then takes the normal path with its write-tests step\./);
      assert.match(r.step("change-locked-tests REWORK").error, /re-implementation\. It changes no test, so change-locked-tests is refused/);
    },
  })),
];

for (const c of cases) {
  test(c.name, () => {
    const r = makeRepo(c.items, c.scenario, c.env);
    for (const [path, text] of Object.entries(c.files ?? {})) r.file(path, text);
    if (c.config) r.config(c.config);
    if (c.files || c.config) r.git("add -A") + r.git("commit -q -m files");
    const out = r.run(c.args); if (process.env.SHOW) console.error(out.stdout, out.stderr);
    c.check(r, out);
  });
}

// The step commands: a session gets each step with `start-next-item` and reports with `check-answer`. The test does the work of the sessions.
// A transcript of the test agent in a change-locked-tests step: one model call with this count of output tokens, so its W is 5 x out.
const used = (out) => [{ type: "user", timestamp: "2099-01-01T00:00:00Z", message: { content: "harness/out/FIRST/change-locked-tests-prompt.md" } },
  { type: "assistant", timestamp: "2099-01-01T00:00:01Z", message: { id: `out-${out}`, model: "claude-sonnet-5-5", content: [], usage: { input_tokens: 0, output_tokens: out } } }].map((e) => JSON.stringify(e)).join("\n");
const spec = { "e2e/workflows/first.spec.ts": 'impl-FIRST\n"@FIRST"' };
const compilerRejection = "error[E0277]: the trait bound `Engine: Default` is not satisfied";
const activeShow = `#[cfg(unix)]
#[tokio::test]
async fn opens_the_garage() {
    assert!(rig::open_garage().await);
}
`;
const appendShow = `
/// @SHOW-OPEN @SHOW-NEW: If the desk cannot keep the old locator for recovery,
/// New must leave the current show and the next startup unchanged.
#[cfg(unix)]
#[tokio::test]
async fn new_refuses_to_replace_a_locator_when_its_backup_path_is_too_long() {
    assert!(!rig::replace_locator().await);
}
`;
const lockedChecks = `impl-FIRST
await page.getByRole("button", { name: "Go" }).click();
expect(dmx(1))
  .toBe(255);
#[expect(
    clippy::disallowed_types,
    reason = "The helper uses a clock."
)]
assert_eq!(frame[0], 255);
"@FIRST"`;
const changedLocator = lockedChecks.replace('"Go"', '"Play"').replace("\n  .toBe", ".toBe");
const steps = [
  ...[false, true].map((marked) => ({
    name: marked ? "a workflow marked (one work item) goes from scout to write-tests without size-item" : "the steps of a workflow go from scout to size-item, write-tests, write-code and review",
    items: [marked ? "FIRST First workflow. (one work item) Keep both parts together." : "FIRST First workflow."],
    work: [
      { want: { phase: "scout", worker: "Scout", model: "gpt-6.2-sol", effort: "xhigh", fresh: false }, files: { "harness/out/FIRST/scout.md": "- works in part" } },
      ...(marked ? [] : [{ want: { phase: "size-item", worker: "Check", model: "opus", fresh: true }, answer: { slices: [{ name: "FIRST", text: "one", size: "hard" }] } }]),
      { want: { phase: "write-tests", worker: "Test", ...(marked ? {} : { model: "opus", effort: "xhigh" }), attempt: 1 }, files: spec, answer: { status: "done" } },
      { want: { phase: "write-code", worker: "Build", fresh: true }, files: { "impl-FIRST": "x", "harness/out/gate.log": null }, answer: { status: "done", notes: "The cue model is in one file." } },
      { want: { phase: "review", worker: "Check", fresh: true }, answer: { verdict: "pass", findings: [] } },
      { want: { result: "done", id: "FIRST" } },
    ],
    check: (r) => {
      assert.deepEqual(r.plan(), { FIRST: true });
      assert.match(readFileSync(join(r.root, "harness/out/gate.log"), "utf8"), /^\$ node check\.mjs$/m);
      assert.equal(r.git("rev-list --count HEAD"), "2", "one commit after the start");
      assert.equal(r.git("rev-parse HEAD"), r.git("rev-parse origin/main"));
      assert.match(r.git("log --format=%b -1"), /The cue model is in one file\./);
      assert.match(readFileSync(join(r.root, "harness/out/FIRST/write-code-prompt.md"), "utf8"), /### The report of the scout\n\n- works in part\n/);
      assert.doesNotMatch(readFileSync(join(r.root, "harness/out/FIRST/review-prompt.md"), "utf8"), /The report of the scout/);
    },
  })),
  {
    name: "a new test that hangs in the check that it fails first stops with each process of its tree, and run.log names the tests that did not end",
    config: { timeoutMinutes: { silent: 0.05 } },
    work: [
      { want: { phase: "scout" } },
      { want: { phase: "size-item" }, answer: { slices: [{ name: "FIRST", text: "one", size: "normal" }] } },
      { want: { phase: "write-tests" }, files: { "e2e/workflows/first.spec.ts": 'HANG\n"@FIRST"' } },
      { want: { phase: "write-code", attempt: 1 } },
    ],
    check: (r) => {
      treeGone(r);
      assert.match(readFileSync(join(r.root, "harness/out/run.log"), "utf8"), /FIRST write-tests: the test run of the new tests printed no line for 0\.05 minutes, and the script stopped it: node check\.mjs e2e\/workflows\/first\.spec\.ts\. These tests did not end: rig::slow; e2e\/workflows\/first\.spec\.ts:1 e2e\/workflows\/first\.spec\.ts\.\n/);
    },
  },
  {
    name: "a write-code step that fails the gate gets the same step again, with the reason and a warm session",
    work: [
      { want: { phase: "scout" } },
      { want: { phase: "size-item" }, answer: { slices: [{ name: "FIRST", text: "one", size: "normal" }] } },
      { want: { phase: "write-tests" }, files: spec },
      { want: { phase: "write-code", attempt: 1, fresh: true } },
      { want: { phase: "write-code", attempt: 2, fresh: false, effort: "xhigh" }, files: { "impl-FIRST": "x" }, ago: 7 },
      { want: { phase: "review" }, answer: { verdict: "fail", findings: [{ severity: "blocker", text: "Fixed value." }] } },
      { want: { phase: "write-code", attempt: 3, fresh: false } },
      { want: { phase: "review" }, answer: { verdict: "pass", findings: [] } },
      { want: { result: "done" } },
    ],
    check: (r) => {
      assert.equal(r.plan().FIRST, true);
      assert.match(readFileSync(join(r.root, "harness/out/FIRST/write-code-prompt.md"), "utf8"), /Fixed value\./);
      const runLog = readFileSync(join(r.root, "harness/out/run.log"), "utf8");
      for (const [attempt, cause, minutes] of [[1, "first", 0], [2, "gate-suite", 7], [3, "review", 0]]) assert.match(runLog, new RegExp(`FIRST write-code ${attempt} usage: .*, W 0k, ctxMax 0k, prologue 0, cause ${cause}, minutes ${minutes}\n`));
      assert.match(runLog, /FIRST review 2 orchestrator: calls 0, W 0k/);
      assert.match(r.git("log --format=%b -1"), /^Tokens: W 0k \(workers 0k, scout 0k, orchestrator 0k\), calls 0, bypasses 0$/m);
    },
  },
  ...["e2e/workflows/first.spec.ts", "crates/rig/tests/kill.rs", ".cargo/mutants.toml"].map((file) => ({
    name: `a blocker of the review in ${file} goes to the test agent, and then to the warm build agent`,
    work: [
      { want: { phase: "scout" } },
      { want: { phase: "size-item" }, answer: { slices: [{ name: "FIRST", text: "one", size: "normal" }] } },
      { want: { phase: "write-tests" }, files: spec },
      { want: { phase: "write-code", attempt: 1 }, files: { "impl-FIRST": "x" } },
      { want: { phase: "review" }, answer: { verdict: "fail", findings: [{ severity: "blocker", file, text: "No check of the fade." }, { severity: "blocker", file: "ui/src/Execute.tsx", text: "Fixed value." }] } },
      { want: { phase: "change-locked-tests", worker: "Test", attempt: 2, fresh: false } },
      { want: { phase: "write-code", attempt: 2, fresh: false } },
      { want: { phase: "review" }, answer: { verdict: "pass", findings: [] } },
      { want: { result: "done" } },
    ],
    check: (r) => {
      assert.match(readFileSync(join(r.root, "harness/out/FIRST/change-locked-tests-prompt.md"), "utf8"), /No check of the fade\./);
      assert.doesNotMatch(readFileSync(join(r.root, "harness/out/FIRST/change-locked-tests-prompt.md"), "utf8"), /Fixed value\./);
      assert.match(readFileSync(join(r.root, "harness/out/FIRST/write-code-prompt.md"), "utf8"), /Fixed value\./);
    },
  })),
  {
    name: "a test_wrong answer of the build agent goes once to the test agent and back to the warm build agent, and a second one blocks the item",
    work: [
      { want: { phase: "scout" } },
      { want: { phase: "size-item" }, answer: { slices: [{ name: "FIRST", text: "one", size: "normal" }] } },
      { want: { phase: "write-tests" }, files: spec },
      { want: { phase: "write-code", attempt: 1 }, answer: { status: "test_wrong", tests: ["e2e/workflows/first.spec.ts"], reason: "The button Go has the name Play now." } },
      { want: { phase: "change-locked-tests", worker: "Test", fresh: true, attempt: 1 } },
      { want: { phase: "write-code", worker: "Build", attempt: 1, fresh: false }, answer: { status: "test_wrong", tests: ["e2e/workflows/first.spec.ts"], reason: "The fade is wrong." } },
      { want: { result: "blocked", id: "FIRST" } },
    ],
    check: (r) => {
      const read = (path) => readFileSync(join(r.root, "harness/out/FIRST", path), "utf8");
      assert.match(read("change-locked-tests-prompt.md"), /Locked tests: e2e\/workflows\/first\.spec\.ts\n[\s\S]*these locked tests are wrong: e2e\/workflows\/first\.spec\.ts\.\nIts reason: The button Go has the name Play now\.\nChange only locators and helpers, and keep each check/);
      assert.match(read("write-code-prompt.md"), /The test agent changed the locators and helpers of the locked tests that you named/);
      assert.match(read("BLOCKED.md"), /a locked test is wrong again, after the test agent changed it once\. The owner decides\.\nTests: e2e\/workflows\/first\.spec\.ts\nReason: The fade is wrong\./);
    },
  },
  // CHECK-GUARD: after a "test_wrong" answer, the test agent keeps each check of each locked test, unless the item text allows a change of that test.
  ...[
    { name: "changes the value of a check", test: lockedChecks.replace("toBe(255)", "toBe(0)"), lost: /- e2e\/workflows\/first\.spec\.ts: expect\(dmx\(1\)\)\.toBe\(255\)\n/ },
    { name: "removes a check of a Rust test", test: lockedChecks.replace("assert_eq!(frame[0], 255);\n", ""), lost: /- e2e\/workflows\/first\.spec\.ts: assert_eq!\(frame\[0\],255\)\n/ },
    { name: "changes only a locator", test: changedLocator, lost: null },
    { name: "changes the Rust check after #[expect]", test: lockedChecks.replace("frame[0], 255", "frame[0], 0"), lost: /- e2e\/workflows\/first\.spec\.ts: assert_eq!\(frame\[0\],255\)\n/ },
    { name: "changes a locator and rewords the reason in #[expect]", test: changedLocator.replace("a clock", "the rig clock"), lost: null },
    { name: "changes a check that the item text allows", items: ["FIRST First workflow. (the tests may change: owner, 2026-12-13)"], test: 'impl-FIRST\n"@FIRST"', lost: null },
    { name: "changes a check that the item text allows with a word before \"tests\"", items: ["FIRST First workflow; the test step may change the Rust tests that set the rule. (owner, 2026-12-12)"], test: 'impl-FIRST\n"@FIRST"', lost: null },
  ].map((c) => ({
    name: `after a test_wrong answer, a test agent that ${c.name} ${c.lost ? "gets the step again" : "gives the work back to the build agent"}`,
    items: c.items,
    work: [
      { want: { phase: "scout" } },
      { want: { phase: "size-item" }, answer: { slices: [{ name: "FIRST", text: "one", size: "normal" }] } },
      { want: { phase: "write-tests" }, files: { "e2e/workflows/first.spec.ts": lockedChecks } },
      { want: { phase: "write-code", attempt: 1 }, answer: { status: "test_wrong", tests: ["e2e/workflows/first.spec.ts"], reason: "The button Go has the name Play now." } },
      { want: { phase: "change-locked-tests", attempt: 1 }, files: { "e2e/workflows/first.spec.ts": c.test } },
      ...(c.lost ? [{ want: { phase: "change-locked-tests", attempt: 2, fresh: false }, files: { "e2e/workflows/first.spec.ts": changedLocator } }] : []),
      { want: { phase: "write-code", worker: "Build", fresh: false } },
    ],
    check: (r) => {
      const read = readFileSync(join(r.root, "harness/out/FIRST/change-locked-tests-prompt.md"), "utf8");
      if (c.lost) assert.match(read, new RegExp(`ERROR: you changed or removed these checks of locked tests:\n${c.lost.source}`));
      else assert.doesNotMatch(read, /ERROR/);
    },
  })),
  {
    name: "a feature that is already there goes from the write-tests step to the review, and a pass marks it done with the test only",
    work: [
      { want: { phase: "scout" } },
      { want: { phase: "size-item" }, answer: { slices: [{ name: "FIRST", text: "one", size: "normal" }] } },
      { want: { phase: "write-tests" }, files: { ...spec, "impl-FIRST": "x" }, answer: { status: "already_there", notes: "The fader already sets the value." } },
      { want: { phase: "review", worker: "Check", fresh: true }, answer: { verdict: "pass", findings: [] } },
      { want: { result: "done", id: "FIRST" } },
    ],
    check: (r) => { assert.equal(r.plan().FIRST, true); assert.match(readFileSync(join(r.root, "harness/out/FIRST/review-prompt.md"), "utf8"), /already there.*The fader already sets the value\./s); },
  },
  ...[
    { change: "only the docs and the harness", files: { "DECISIONS.md": "- One.\n", "GLOSSARY.md": "- Cue.\n", "PLAN-HISTORY.md": "- Old.\n", "harness/prompts/scout.md": "Scout.\n" } },
    { change: "the code", files: { "ui/new.ts": "x" } },
  ].map((c) => ({
    name: `a slice after a change of ${c.change} starts at its write-tests step with the scout report of its parent`,
    work: [
      { want: { phase: "scout", id: "FIRST" }, files: { "harness/out/FIRST/scout.md": "- The cue list works." } },
      { want: { phase: "size-item", id: "FIRST" }, answer: { slices: [{ name: "THIN", text: "Thin slice.", size: "normal" }, { name: "MORE", text: "Second slice.", size: "normal" }] } },
      { want: { result: "split", id: "FIRST" }, files: c.files },
      { want: { phase: "write-tests", id: "THIN", attempt: 1 } },
    ],
    check: (r) => {
      const head = r.git("rev-parse HEAD~2").slice(0, 8);
      assert.match(readFileSync(join(r.root, "harness/out/THIN/scout.md"), "utf8"), new RegExp(`^From the scout of FIRST at ${head}\n\n- The cue list works\.`));
      assert.match(readFileSync(join(r.root, "harness/out/THIN/write-tests-prompt.md"), "utf8"), new RegExp(`### The report of the scout\n\nFrom the scout of FIRST at ${head}\n\n- The cue list works\.`));
      assert.match(readFileSync(join(r.root, "harness/out/run.log"), "utf8"), /BYPASS THIN write-tests 1: use the scout report of FIRST; replaced the scout step/);
    },
  })),
  ...[
    { layout: "one file", refs: "(Q1, A 5)", decisions: { "DECISIONS.md": "# Decisions\n\n- One. (Q1)\n- Ten. (Q10)\n- Five. (M3, A 5)\n- Fifty. (A 50)\n" } },
    { layout: "DECISIONS.md and decisions/", refs: "(Q1, A 5)", decisions: { "DECISIONS.md": "# Decisions\n\n- One. (Q1)\n- Ten. (Q10)\n", "decisions/models.md": "# Models\n\n- Five. (M3, A 5)\n- Fifty. (A 50)\n" } },
    { layout: "one file, the item also names marks of other files", refs: "(drafts Q10 of `FSM.md`) (D3-A50) (owner, 2026-12-18; Q1, A 5)", decisions: { "DECISIONS.md": "# Decisions\n\n- One. (Q1)\n- Ten. (Q10)\n- Five. (M3, A 5)\n- Fifty. (A 50)\n" } },
  ].map((c) => ({
    name: `the prompt of a step has the decision lines that the item names (${c.layout}) and the newest handover entry`,
    files: {
      "PLAN.md": `# Plan\n\n## 3. Workflows\n\n- [ ] FIRST First workflow. ${c.refs}\n\n## 5. Handover log\n\n### 2026-12-10, old\n\n- Old entry.\n\n### 2026-12-11, new\n\n- Next: FIRST.\n\n## 6. Removed code\n`,
      ...c.decisions,
      "GLOSSARY.md": "# Glossary\n\n- Cue: a state of the stage.\n",
    },
    work: [
      { want: { phase: "scout" }, files: { "harness/out/FIRST/scout.md": "- The cue list works." } },
      { want: { phase: "size-item" }, answer: { slices: [{ name: "FIRST", text: "one", size: "normal" }] } },
      { want: { phase: "write-tests" } },
    ],
    check: (r) => {
      const prompt = (phase) => readFileSync(join(r.root, `harness/out/FIRST/${phase}-prompt.md`), "utf8");
      for (const phase of ["size-item", "write-tests"]) {
        assert.match(prompt(phase), /The context below is current\. Read more only when you need it\./);
        assert.match(prompt(phase), /- One\. \(Q1\)\n- Five\. \(M3, A 5\)\n/);
        assert.doesNotMatch(prompt(phase), /Ten\.|Fifty\.|Old entry\./);
        assert.match(prompt(phase), /### 2026-12-11, new\n\n- Next: FIRST\./);
        assert.match(prompt(phase), /files\n.*start/);
        assert.match(prompt(phase), /- The cue list works\./);
        assert.doesNotMatch(prompt(phase), /AGENTS\.md|parallel/);
      }
      assert.doesNotMatch(prompt("size-item"), /Cue: a state of the stage\./);
      assert.match(prompt("write-tests"), /Cue: a state of the stage\./);
    },
  })),
  {
    name: "the scout prompt asks for the verdicts, the traps, the locked tests, one probe script and the screenshots, and for no build design",
    work: [
      { want: { phase: "scout" } },
      { want: { phase: "size-item" } },
    ],
    check: (r) => {
      const prompt = readFileSync(join(r.root, "harness/out/FIRST/scout-prompt.md"), "utf8");
      for (const section of ["Verdicts", "Traps for the test", "Traps for the build", "Locked tests", "Probe script", "Screenshots"]) assert.match(prompt, new RegExp(`- "${section}": `));
      assert.match(prompt, /Do not design the build/);
      assert.match(prompt, /Start no agents\. Do the job yourself, as `DECISIONS\.md` asks\./);
      assert.doesNotMatch(prompt, /Find the interfaces|The interfaces and the data sources/);
    },
  },
  {
    name: "a scout that changes a file outside harness/out gets the step again",
    work: [
      { want: { phase: "scout", attempt: 1 }, files: { "e2e/scratch.spec.ts": "x", "harness/out/FIRST/scout.md": "- missing" } },
      { want: { phase: "scout", attempt: 2, fresh: false }, files: { "e2e/scratch.spec.ts": null } },
      { want: { phase: "size-item", attempt: 1 } },
    ],
    check: (r) => assert.match(readFileSync(join(r.root, "harness/out/FIRST/scout-prompt.md"), "utf8"), /outside harness\/out\/: e2e\//),
  },
  {
    name: "a write-tests step that removes a sleep, and adds a delta of frames and the OS2L trigger get_time elapsed absolute, goes to write-code",
    files: { "e2e/helper.ts": "await sleep(5);\n" },
    work: [
      { want: { phase: "scout" } },
      { want: { phase: "size-item" }, answer: { slices: [{ name: "FIRST", text: "one", size: "normal" }] } },
      { want: { phase: "write-tests" }, files: { ...spec, "e2e/helper.ts": "await later();\nexpect(frames().length).toBeGreaterThan(last + 2);\nsend(\"deck 1 get_time elapsed absolute\");\n" } },
      { want: { phase: "write-code", attempt: 1 } },
    ],
    check: () => {},
  },
  {
    name: "the decisions of each write-code try go to decisions.md and to the review prompt, and no other step has the list",
    work: [
      { want: { phase: "scout" } },
      { want: { phase: "size-item" }, answer: { slices: [{ name: "FIRST", text: "one", size: "normal" }] } },
      { want: { phase: "write-tests" }, files: spec },
      { want: { phase: "write-code", attempt: 1 }, answer: { status: "done", decisions: [{ decision: "A fade keeps its old time.", options: ["keep the time", "reset the time"], why: "The item does not say." }] } },
      { want: { phase: "write-code", attempt: 2 }, files: { "impl-FIRST": "x" }, answer: { status: "done", decisions: [{ decision: "I assume one universe.", options: ["one", "all"], why: "The rig has one." }] } },
      { want: { phase: "review" }, answer: { verdict: "pass", findings: [] } },
      { want: { result: "done" } },
    ],
    check: (r) => {
      const read = (path) => readFileSync(join(r.root, "harness/out/FIRST", path), "utf8");
      const list = "- A fade keeps its old time. Options: keep the time; reset the time. Why: The item does not say.\n- I assume one universe. Options: one; all. Why: The rig has one.";
      assert.equal(read("decisions.md"), `# The decisions of the build agent for FIRST\n\n${list}\n`);
      assert.ok(read("review-prompt.md").includes(`not in the item text, \`DECISIONS.md\` or \`decisions/\` (also in \`harness/out/FIRST/decisions.md\`):\n${list}\n`));
      assert.match(read("write-code-prompt.md"), /into "decisions": what you decided or assumed, the options, and why\..*"decisions": \{"type": "array"/s);
      for (const phase of ["scout", "size-item", "write-tests"]) assert.doesNotMatch(read(`${phase}-prompt.md`), /decisions"/, phase);
    },
  },
  // The mutation tests of the crates run after the full test run of the code (owner, 2026-12-18).
  ...[
    {
      name: "a mutant that survives goes to the test agent, a module test or a reason in the exclude list ends it, the run line has the W of each step of the route, and the review keeps the tries of the item",
      code: { "crates/rig/src/lib.rs": "mutant flip\nmutant drop\nmutant same\n" },
      spec: { "e2e/workflows/first.spec.ts": 'impl-FIRST\nui flip\n"@FIRST"' },
      then: [
        { want: { phase: "change-locked-tests", worker: "Test", attempt: 1, fresh: false }, files: { "crates/rig/tests/kill.rs": "sleep", "../transcripts/test-1.jsonl": used(2000) } },
        { want: { phase: "change-locked-tests", worker: "Test", attempt: 1, fresh: false }, files: { "crates/rig/tests/kill.rs": "flip drop", ".cargo/mutants.toml": "exclude_re = [\n  # The same answer for each input.\n  'same',\n]\n", "../transcripts/test-1.jsonl": null, "../transcripts/test-2.jsonl": used(3000) } },
        { want: { phase: "review" }, answer: { verdict: "fail", findings: [{ severity: "blocker", file: "ui/src/Execute.tsx", text: "Fixed value." }] } },
        { want: { phase: "write-code", attempt: 2, fresh: false } },
        { want: { phase: "review" }, answer: { verdict: "pass", findings: [] } },
        { want: { result: "done" } },
      ],
      log: [/FIRST mutants: mutants 3, caught 0, caught by UI tests 1, survived 2, unviable 0, equivalent 0, minutes 0, W 0k\n/, /FIRST mutants: mutants 2, caught 2, caught by UI tests 0, survived 0, unviable 0, equivalent 1, minutes 0, W 25k\n/],
      file: ["crates/rig/src/lib.rs", "mutant flip\nmutant drop\nmutant same\n"],
    },
    {
      name: "mutation selection: skip only listed test-support coordination, not a mixed function, a debug method with the same name or a test-only data accessor",
      spec: { ...spec, "crates/rig/tests/kill.rs": "send Output::ready Snapshot::sent" },
      code: { "crates/rig/src/lib.rs": `pub fn send(enabled: bool, level: u8) -> bool {
    #[cfg(feature = "test-support")]
    { std::thread::yield_now(); }
    enabled && level > 0 // mutant send
}

/// Wait for both test workers.
#[cfg(feature = "test-support")]
pub fn ready(rx: &std::sync::mpsc::Receiver<()>) -> bool {
    rx.recv().is_ok() && rx.recv().is_ok() // mutant ready
}

pub struct Output(pub bool);
impl Output {
    #[cfg(debug_assertions)]
    pub fn ready(&self, live: bool) -> bool {
        self.0 && live // mutant Output::ready
    }
}

pub struct Snapshot(pub [u8; 512]);
impl Snapshot {
    #[cfg(feature = "test-support")]
    pub fn sent(&self, channel: usize, value: u8) -> bool {
        channel < self.0.len() && self.0[channel] == value // mutant Snapshot::sent
    }
}
` },
      then: [{ want: { phase: "review" }, answer: pass.answer }, { want: { result: "done" } }],
      selection: [["Output::ready", "Snapshot::sent", "send"]],
      log: [/selected 3, reused 0\b/, /mutants 3\b/, /caught 3\b/, /caught by UI tests 0\b/, /equivalent 0\b/, /test-only 1\b/],
    },
    ...[
      ["priority"], ["off"], ["no changed target"], ["unavailable"], ["doc tests"], ["unknown docs"],
      ["missing phase results", "missing"], ["wrong nextest failure code", "wrong"],
    ].map(([order, badReport]) => ({
      name: `mutation test order: ${order}`,
      order, badReport,
      env: { STUB_REPORT: badReport, HARNESS_NEXTEST: order === "off" ? undefined : "1", STUB_TOOL: order === "unavailable" ? "no" : "yes",
        STUB_DOCS: order === "doc tests" ? "10 tests, 0 benchmarks" : order === "unknown docs" ? "unknown" : "0 tests, 0 benchmarks" },
      // Only the unchanged target catches flip.
      files: { "crates/rig/tests/patch.rs": "#[test]\nfn flips_the_value() {}\n" },
      spec: order === "no changed target" ? spec : { ...spec, "crates/rig/tests/show.rs": "#[test]\nfn saves_the_show() {}\n",
        ...(badReport && { "e2e/workflows/first.spec.ts": 'impl-FIRST\nui drop\n"@FIRST"' }) },
      code: { "crates/rig/src/lib.rs": badReport ? "mutant flip\nmutant drop\n" : "mutant flip\n" },
      then: [{ want: { phase: "review" }, answer: pass.answer }, { want: { result: "done" } }],
      selection: badReport ? [["drop", "flip"], ["drop"]] : [["flip"]],
      log: badReport ? [/Retry with Cargo/, /mutants 2, caught 1, caught by UI tests 1, survived 0\b/] : [/mutants 1, caught 1\b/],
    })),
    {
      name: "mutation selection: a new Rust test in an existing target repeats survivors and crate and UI timeouts, a production change repeats all",
      config: { timeoutMinutes: { silent: 0.05 } },
      spec: { "e2e/workflows/first.spec.ts": 'impl-FIRST\nui glow\nui fade\n"@FIRST"', "crates/rig/tests/kill.rs": "#[test]\nfn flips_the_value() {\n    assert!(rig::flip());\n}\n" },
      code: { "crates/rig/src/lib.rs": "mutant flip\nmutant glow\nmutant slow\nmutant fade\nmutant drop\n", "harness/out/slow-ui": "1", "harness/out/slow-crate": "1" },
      then: [
        { want: { phase: "change-locked-tests", attempt: 1 }, files: { "crates/rig/tests/kill.rs": "#[test]\nfn keeps_slow_frames() {\n    assert!(!rig::drop_frame(rig::slow_frame()));\n}\n\n#[test]\nfn flips_the_value() {\n    assert!(rig::flip());\n}\n", "harness/out/slow-ui": null, "harness/out/slow-crate": null } },
        { want: { phase: "review" }, answer: fail.answer },
        { want: { phase: "write-code", attempt: 2 }, files: { "crates/rig/src/lib.rs": "mutant flip\nmutant glow\nmutant slow\nmutant fade\nmutant drop\nchanged\n" } },
        { want: { phase: "review" }, answer: pass.answer },
        { want: { result: "done" } },
      ],
      selection: [["drop", "fade", "flip", "glow", "slow"], ["drop", "fade", "slow"], ["drop", "fade", "flip", "glow", "slow"]],
      ui: [["drop", "fade", "glow"], ["fade"], ["fade", "glow"]],
      log: [/reused 2\b/, /timeouts? [12]\b/],
      file: ["crates/rig/src/lib.rs", "mutant flip\nmutant glow\nmutant slow\nmutant fade\nmutant drop\nchanged\n"],
    },
    {
      name: "mutation selection: an ordinary compiler rejection remains unviable after a new test",
      env: { STUB_BUILD_ERROR: compilerRejection },
      code: { "crates/rig/src/lib.rs": "mutant reject\nmutant drop\n" },
      then: [
        { want: { phase: "change-locked-tests" }, files: { "crates/rig/tests/frames.rs": "#[test]\nfn keeps_the_frame() { assert!(!rig::drop_frame()); }\n" } },
        { want: { phase: "review" }, answer: pass.answer },
        { want: { result: "done" } },
      ],
      selection: [["drop", "reject"], ["drop"]],
      log: [/selected 1, reused 1\b/, /mutants 2, caught 1, caught by UI tests 0, survived 0, unviable 1\b/],
    },
    ...[false, true].map((changed) => ({
      name: changed ? "mutation selection: changing an existing cfg attribute as well as appending a test repeats all mutants"
        : "mutation selection: appending a documented cfg(unix) tokio test repeats only the survivor",
      spec: { ...spec, "crates/rig/tests/active_show.rs": activeShow },
      code: { "crates/rig/src/lib.rs": "mutant open_garage\nmutant replace_locator\n" },
      then: [
        { want: { phase: "change-locked-tests" }, files: { "crates/rig/tests/active_show.rs": (changed ? activeShow.replace("cfg(unix)", "cfg(windows)") : activeShow) + appendShow } },
        { want: { phase: "review" }, answer: pass.answer },
        { want: { result: "done" } },
      ],
      selection: [["open_garage", "replace_locator"], changed ? ["open_garage", "replace_locator"] : ["replace_locator"]],
    })),
    {
      name: "mutation selection: each crate gets its own baseline and only the survivor runs after a new async test in an existing target",
      spec: { "e2e/workflows/first.spec.ts": 'impl-FIRST\nui field\nui flip\n"@FIRST"', "crates/rig/tests/kill.rs": "#[test]\nfn starts_ready() {\n    assert!(rig::is_ready());\n}\n" },
      code: { "crates/outputs/src/lib.rs": "mutant field\n", "crates/rig/src/lib.rs": "mutant flip\nmutant drop\n" },
      then: [
        { want: { phase: "change-locked-tests" }, files: { "crates/rig/tests/kill.rs": "#[test]\nfn starts_ready() {\n    assert!(rig::is_ready());\n}\n\n/// The rig keeps the first frame.\n#[tokio::test]\nasync fn keeps_first_frame() {\n    assert!(!rig::frame_dropped().await);\n}\n" } },
        { want: { phase: "review" }, answer: pass.answer },
        { want: { result: "done" } },
      ],
      selection: [["field"], ["drop", "flip"], ["drop"]],
      reports: ["crates/outputs/src/lib.rs", "crates/rig/src/lib.rs"],
      log: [/selected 1, reused 2\b/, /mutants 3, caught 1, caught by UI tests 2, survived 0,/],
    },
    {
      name: "mutation selection: the UI checks the field deletion again with the survivor in its file and the other file keeps its result",
      spec: { "e2e/workflows/first.spec.ts": 'impl-FIRST\nui field\n"@FIRST"', "crates/rig/tests/levels.rs": "#[test]\nfn flips_the_value() {\n    assert!(rig::flip());\n}\n" },
      code: { "crates/rig/src/lib.rs": "mutant field\nmutant drop\n", "crates/rig/src/levels.rs": "mutant flip\n" },
      then: [
        { want: { phase: "change-locked-tests" }, files: { "crates/rig/tests/frames.rs": "#[test]\nfn keeps_the_frame() {\n    assert!(!rig::frame_dropped());\n}\n" } },
        { want: { phase: "review" }, answer: pass.answer },
        { want: { result: "done" } },
      ],
      selection: [["drop", "field", "flip"], ["drop", "field"]],
      ui: [["drop", "field"], ["field"]],
      log: [/selected 2, reused 1\b/, /mutants 3, caught 2, caught by UI tests 1, survived 0,/],
    },
    ...["drop", "slow"].map((word) => ({
      name: word === "slow" ? "mutation selection: an interrupted round with no survivor repeats the timeout and the missing mutation"
        : "mutation selection: an incomplete outcomes.json keeps the time limit and repeats the missing mutation until a test catches it",
      config: { timeoutMinutes: { mutants: 0.05 } },
      spec: { ...spec, "crates/rig/tests/kill.rs": "flip" },
      code: { "crates/rig/src/lib.rs": `mutant flip\nmutant ${word}\nmutant gap\n`, "harness/out/partial": "1", "harness/out/slow-crate": "1" },
      then: [
        { want: { phase: "change-locked-tests" }, files: { "harness/out/partial": null, "harness/out/slow-crate": null, "crates/rig/tests/more.rs": word } },
        { want: { phase: "change-locked-tests" }, files: { "crates/rig/tests/last.rs": "gap" } },
        { want: { phase: "review" }, answer: pass.answer },
        { want: { result: "done" } },
      ],
      selection: [[word, "flip", "gap"].sort(), [word, "gap"].sort(), ["gap"]],
      log: [/missing 1\b/, /stopped at the time limit of 0\.05 minutes/],
      prompt: ["change-locked-tests", /these mutants:\n- crates\/rig\/src\/lib\.rs:3:1: replace gap\nThe change of each mutant/],
      file: ["crates/rig/src/lib.rs", `mutant flip\nmutant ${word}\nmutant gap\n`],
    })),
    {
      name: "a mutant that a crate test caught runs again after the test agent changed the tests",
      code: { "crates/rig/src/lib.rs": "mutant flip\nmutant drop\n", "crates/rig/tests/kill.rs": "flip" },
      then: [
        { want: { phase: "change-locked-tests", attempt: 1 }, files: { "crates/rig/tests/kill.rs": "drop" } },
        { want: { phase: "change-locked-tests", attempt: 1 } },
      ],
      log: [/FIRST mutants: mutants 2, caught 1, caught by UI tests 0, survived 1, /, /FIRST mutants: mutants 2, caught 1, caught by UI tests 0, survived 1, /],
      prompt: ["change-locked-tests", /these mutants:\n- crates\/rig\/src\/lib\.rs:1:1: replace flip\nThe change of each mutant/],
      iterate: false,
    },
    {
      name: "the mutation route blocks the item after its own limit of tries",
      code: { "crates/rig/src/lib.rs": "mutant flip\nmutant drop\nmutant same\n" },
      then: [1, 2, 3].map(() => ({ want: { phase: "change-locked-tests", attempt: 1 } })).concat({ want: { result: "blocked" } }),
      prompt: ["change-locked-tests", /The tests of its crate and the UI tests of the item pass with each of these mutants:\n- crates\/rig\/src\/lib\.rs:1:1: replace flip\n- crates\/rig\/src\/lib\.rs:2:1: replace drop\n- crates\/rig\/src\/lib\.rs:3:1: replace same\n/],
      blocked: /The mutation tests are not done after 3 tries of the test agent\./,
    },
    {
      name: "a mutation run that passes its time limit stops, and each file of the diff gets its content back",
      config: { timeoutMinutes: { mutants: 0.05 } },
      code: { "crates/rig/src/lib.rs": "mutant flip\nHANG\n" },
      then: [{ want: { phase: "review" } }],
      prompt: ["review", /\b[Ii]nconclusive\b[\s\S]*?^- crates\/rig\/src\/lib\.rs:1:1: replace flip$/m],
      log: [/mutants: crates\/rig\/src\/lib\.rs goes back to its content before the mutation run\n/, /FIRST mutants: mutants 1, caught 0, caught by UI tests 0, survived 0, unviable 0, equivalent 0, minutes 0, W 0k, stopped at the time limit of 0\.05 minutes\n/],
      file: ["crates/rig/src/lib.rs", "mutant flip\nHANG\n"],
    },
    {
      name: "a crate test that fails with no mutation goes back to the build agent",
      code: { "crates/rig/src/lib.rs": "mutant flip\n", "harness/out/broken": "x" },
      then: [{ want: { phase: "write-code", attempt: 2, fresh: false } }],
      prompt: ["write-code", /ERROR: the tests of the crates that the item changes fail with no mutation\./],
    },
  ].map((c) => ({
    name: c.name,
    config: c.config,
    env: c.env,
    files: c.files,
    work: [
      { want: { phase: "scout" } },
      { want: { phase: "size-item" }, answer: { slices: [{ name: "FIRST", text: "one", size: "normal" }] } },
      { want: { phase: "write-tests" }, files: c.spec ?? spec },
      { want: { phase: "write-code", attempt: 1 }, files: { "impl-FIRST": "x", ...c.code } },
      ...c.then,
    ],
    check: (r) => {
      const runLog = readFileSync(join(r.root, "harness/out/run.log"), "utf8");
      for (const line of c.log ?? []) assert.match(runLog, line);
      if (c.prompt) assert.match(readFileSync(join(r.root, `harness/out/FIRST/${c.prompt[0]}-prompt.md`), "utf8"), c.prompt[1]);
      if (c.file) assert.equal(readFileSync(join(r.root, c.file[0]), "utf8"), c.file[1]);
      if (c.blocked) assert.match(readFileSync(join(r.root, "harness/out/FIRST/BLOCKED.md"), "utf8"), c.blocked);
      if (c.selection) assert.deepEqual(readFileSync(join(r.root, "harness/out/selection.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line)), c.selection);
      if (c.order) {
        const [{ args, path, profile }, retry] = readFileSync(join(r.root, "harness/out/order.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line));
        if (c.badReport) assert.doesNotMatch(retry.args.join(" "), /--test-tool|--cargo-test-arg/);
        if (c.order !== "priority" && !c.badReport) assert.deepEqual(args, []);
        else {
          assert.deepEqual(args.splice(args.indexOf("--test-tool"), 2), ["--test-tool", "nextest"]);
          assert.match(path, /^\/.*\/priority\.toml$/);
          assert.deepEqual(args.sort(), [
            `--cargo-test-arg=--config-file=${path}`,
            "--cargo-test-arg=--ignore-default-filter",
            "--cargo-test-arg=--no-tests=fail",
            "--cargo-test-arg=--profile=desk",
          ]);
          assert.doesNotMatch(profile, /default-filter/);
          const [desk, rule] = profile.split("[[profile.desk.overrides]]");
          assert.match(desk, /^\[profile\.desk\]$/m);
          assert.match(desk, /^\s*test-threads\s*=\s*1\s*$/m);
          assert.match(desk, /^\s*fail-fast\s*=\s*true\s*$/m);
          assert.match(desk, /^\s*retries\s*=\s*0\s*$/m);
          assert.match(rule, /^\s*filter\s*=\s*["']binary\(=show\)["']\s*$/m);
          assert.match(rule, /^\s*priority\s*=\s*[1-9]\d*\s*$/m);
        }
      }
      if (c.ui) {
        const runs = readFileSync(join(r.root, "harness/out/ui-mutants"), "utf8").split("full\n");
        assert.equal(runs.shift(), "", "the full suite runs before the first UI mutation");
        assert.deepEqual(runs.map((run) => run.trim().split("\n").sort()), c.ui);
      }
      if (c.reports) {
        const dir = join(r.root, "harness/out/FIRST");
        const reports = readdirSync(dir, { recursive: true }).filter((f) => f.endsWith("/mutants.out/outcomes.json"));
        assert.deepEqual(reports.map((f) => {
          const [o] = JSON.parse(readFileSync(join(dir, f), "utf8")).outcomes;
          const diff = readFileSync(join(dir, dirname(f), o.diff_path), "utf8");
          assert.ok(diff.startsWith(`--- ${o.scenario.Mutant.file}\n`));
          return o.scenario.Mutant.file;
        }).sort(), c.reports);
      }
      if (c.iterate === false) {
        const run = JSON.parse(readFileSync(join(HERE, "config.json"), "utf8")).mutants.run;
        assert.doesNotMatch(run, /--iterate/, "--iterate omits timeouts");
        assert.equal(run, "cargo mutants --in-place --in-diff {diff} --timeout-multiplier 2 -o {out}", "Only the tests get a time limit from the baseline.");
      }
      assert.ok(!existsSync(join(r.root, "harness/out/mutants-guard.json")), "no guard of a mutation run stays");
    },
  })),
  {
    name: "a scout that writes no report gets the step again",
    work: [
      { want: { phase: "scout", attempt: 1 }, noReport: true },
      { want: { phase: "scout", attempt: 2, fresh: false } },
      { want: { phase: "size-item", attempt: 1 } },
    ],
    check: (r) => assert.match(readFileSync(join(r.root, "harness/out/FIRST/scout-prompt.md"), "utf8"), /scout\.md does not exist/),
  },
];
for (const c of steps) {
  test(`steps: ${c.name}`, () => {
    const r = makeRepo(c.items ?? ["FIRST First workflow."], {}, c.env);
    for (const [path, text] of Object.entries(c.files ?? {})) r.file(path, text);
    if (c.config) r.config(c.config);
    if (c.files || c.config) r.git("add -A") + r.git("commit -q -m files");
    let got = r.step("start-next-item");
    assert.deepEqual(r.step("start-next-item"), got, "start-next-item gives the same step again");
    for (const w of c.work) {
      for (const [key, value] of Object.entries(w.want)) assert.equal(got[key], value, `${key} of ${JSON.stringify(got)}`);
      if (got.result) {
        if (w === c.work.at(-1)) break;
        for (const [path, text] of Object.entries(w.files ?? {})) r.file(path, text);
        if (w.files) r.git("add -A") + r.git("commit -q -m change");
        got = r.step("start-next-item");
        continue;
      }
      assert.ok(existsSync(join(r.root, got.prompt)));
      for (const [path, text] of Object.entries(w.files ?? {})) r.file(path, text);
      if (got.phase === "scout" && !w.noReport && !existsSync(join(r.root, "harness/out", got.id, "scout.md"))) r.file(`harness/out/${got.id}/scout.md`, "- works");
      if (w.answer) r.file(got.answer, JSON.stringify(w.answer));
      // "ago": the step started this many minutes before check-answer.
      if (w.ago) { const state = JSON.parse(readFileSync(join(r.root, "harness/out/state.json"), "utf8")); r.file("harness/out/state.json", JSON.stringify({ ...state, since: new Date(Date.now() - w.ago * 60_000).toISOString() })); }
      got = r.step("check-answer");
    }
    c.check(r);
  });
}

test("steps: an OS copy error stops the mutation check as inconclusive and the same mutant runs again", () => {
  const r = makeRepo({ Harness: ["FIRST First change."] }, {});
  const step = r.step("start-next-item"), done = JSON.stringify({ status: "done" });
  assert.equal(step.phase, "write-code");
  r.file("crates/engine-server/src/show.rs", "mutant reject\n");
  r.file(step.answer, done);
  const stopped = r.step("check-answer", { STUB_BUILD_ERROR: "error: unable to copy target/debug/incremental/a.o to target/debug/build/b.o: Operation not permitted (os error 1)" });
  assert.ok(stopped.result === "blocked" || stopped.error, `Expected a stop, got ${JSON.stringify(stopped)}`);
  assert.match(stopped.error ?? stopped.why, /inconclusive/i);
  assert.match(stopped.error ?? stopped.why, /os error 1/i);
  assert.doesNotMatch(readFileSync(join(r.root, "harness/out/run.log"), "utf8"), /unviable 1\b/);
  const resume = r.step(stopped.error ? "start-next-item" : "repair-code FIRST");
  assert.equal(resume.phase, "write-code");
  r.file(resume.answer, done);
  assert.equal(r.step("check-answer", { STUB_BUILD_ERROR: compilerRejection }).phase, "review");
  assert.equal(readFileSync(join(r.root, "harness/out/selection.jsonl"), "utf8"), '["reject"]\n["reject"]\n');
});

const returns = [
  { command: "change-locked-tests", phase: "change-locked-tests", worker: "Test", work: (r) => r.file("e2e/workflows/FIRST.spec.ts", 'fixture\n"@FIRST"') },
  { command: "repair-code", phase: "write-code", worker: "Build", work: () => {} },
  // The blocked work does not apply on HEAD any more: the step starts from HEAD, the work stays in the stash, and no new file of the stash stays in the tree.
  { command: "change-locked-tests", phase: "change-locked-tests", worker: "Test", work: (r) => r.file("e2e/workflows/FIXTURE.spec.ts", 'fixture\n"@FIXTURE"'), conflict: true },
];
for (const c of returns) {
  test(`steps: ${c.command} gives a blocked item back with ${c.conflict ? "the reason of the block, and the work that does not apply on HEAD stays in the stash" : "its work and the reason of the block"}`, () => {
    const r = makeRepo({ Workflows: ["FIRST First workflow."], Harness: ["FIXTURE A test fixture."] }, { "size-item": [one], "write-tests": [writeTestsStep], "write-code": [writeCodeStep, { files: { fixture: "x", "impl-FIRST": "y" }, answer: { status: "needs_owner", question: "Can FIRST use the fixture?" } }], review: [pass] });
    assert.equal(r.run().status, 1);
    const tally = join(r.root, "harness/out/FIXTURE/tally.json");
    assert.deepEqual(JSON.parse(readFileSync(tally, "utf8")), { workers: 0, scout: 0, orchestrator: 0, calls: 0, bypasses: 0, tries: 1, blocks: 1 }, "the blocked item keeps its W, its calls and its tries");
    r.file("harness/out/FIXTURE/tally.json", JSON.stringify({ ...JSON.parse(readFileSync(tally, "utf8")), workers: 5000, calls: 3 }));
    if (c.conflict) { r.file("impl-FIRST", "other\n"); r.git("add -A"); r.git("commit -q -m other"); }
    let got = r.step(`${c.command} FIXTURE`);
    assert.equal(got.phase, c.phase);
    assert.equal(got.worker, c.worker);
    if (c.conflict) {
      assert.equal(readFileSync(join(r.root, "impl-FIRST"), "utf8"), "other\n", "the step starts from HEAD");
      assert.ok(!existsSync(join(r.root, "fixture")), "no new file of the stash stays in the tree");
      assert.match(readFileSync(join(r.root, got.prompt), "utf8"), /does not apply on HEAD any more\. It stays in `git stash` as "harness: FIXTURE blocked"/);
      return assert.match(r.git("stash list"), /harness: FIXTURE blocked/);
    }
    assert.ok(existsSync(join(r.root, "fixture")), "the blocked work is back");
    assert.match(readFileSync(join(r.root, got.prompt), "utf8"), /Can FIRST use the fixture\?/);
    c.work(r);
    r.file(got.answer, JSON.stringify({ status: "done" }));
    got = r.step("check-answer");
    if (got.phase === "write-code") { r.file(got.answer, JSON.stringify({ status: "done" })); got = r.step("check-answer"); }
    r.file(got.answer, JSON.stringify({ verdict: "pass", findings: [] }));
    assert.deepEqual(r.step("check-answer"), { result: "done", id: "FIXTURE", commit: r.git("rev-parse --short HEAD") });
    assert.equal(r.plan().FIXTURE, true);
    assert.doesNotMatch(r.git("stash list"), /FIXTURE/);
    assert.match(r.git("log --format=%b -1"), /^Blocks: 1\. Tries before the blocks: 1\.$/m);
    assert.match(r.git("log --format=%b -1"), /^Tokens: W 5k \(workers 5k, scout 0k, orchestrator 0k\), calls 3, bypasses 0$/m, "the new step adds the kept W and calls");
  });
}

test("report: the owner gets the step now, the commits, each blocked item with its question, the W, the flaky tests and the last suite", () => {
  const r = makeRepo(["FIRST First workflow.", "SECOND Second workflow."], { "size-item": [one], "write-tests": [writeTestsStep], "write-code": [writeCodeStep, { answer: { status: "needs_owner", question: "Which colour?", recommendation: "Red, as the rig gives." } }], review: [pass] });
  assert.equal(r.run().status, 1);
  r.git('commit --allow-empty -q -m "OTHER: Other work" -m "Tokens: W 1.50M (workers 1.50M, scout 0k, orchestrator 0k), calls 9, bypasses 0"');
  r.file("harness/out/flaky.json", JSON.stringify([{ at: "2000-01-01 00:00:00+00:00", item: "FIRST", test: "e2e/workflows/x.spec.ts:4 fades" }]));
  const report = () => { assert.deepEqual(r.step("report"), { result: "report", path: "harness/out/REPORT.txt" }); return readFileSync(join(r.root, "harness/out/REPORT.txt"), "utf8"); };
  const [other, first, start] = r.git("log --format=%h -3").split("\n");
  const time = "\\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d:\\d\\d[+-]\\d\\d:\\d\\d", load = "\\d+\\.\\d\\d \\d+\\.\\d\\d \\d+\\.\\d\\d";
  assert.match(report(), new RegExp(`^This report is from ${time}\\.
No step is active\\.
This is the first report\\. The log has 3 commits in the last 24 hours\\.
- ${other} OTHER: Other work
- ${first} FIRST: First workflow
- ${start} start
The harness has 1 blocked item\\.
- SECOND\\. Question: Which colour\\? Recommendation: Red, as the rig gives\\.
The W of these commits and of the active step is 1\\.50M\\.
The full test run found 1 flaky test since the last report\\.
- e2e/workflows/x\\.spec\\.ts:4 fades \\(item FIRST\\)
The last suite started at ${time}\\. It took \\d+ s and it passed\\. The load average of the computer \\(1, 5, 15 min\\) was ${load} at its start and ${load} at its end\\.
$`));
  assert.equal(r.step("start-next-item --item SECOND").phase, "scout");
  assert.match(report(), /^This report is from .*\nThe item SECOND is in the step scout, try 1\.\nThe log has no commits since the last report\.\nThe harness has 1 blocked item\.\n.*\nThe W of these commits and of the active step is 0k\.\nThe full test run found no flaky tests since the last report\.\n/);
});

test("scout-eval: each scout model gets its tries, minutes, W and needs_owner for each item, and the tries, blocks, repair-code and locked-test changes after the scout", () => {
  const use = (model, W, minutes) => `usage: ${model}, calls 9+0, in 0k, out 9k, cache read 900k, cache write 9k, W ${W}, ctxMax 90k, prologue 0, cause first${minutes ? `, minutes ${minutes}` : ""}`;
  const log = [
    "05:47:39 OLD START: Old workflow.", `05:50:00 OLD scout 1 ${use("gpt-6.2-sol", "600k")}`, "05:50:00 OLD scout 1: done", "05:59:00 OLD write-code 1: done", "06:00:00 OLD committed: 0ab74f5c",
    "2026-12-17 10:00:00+01:00 ASK START: Ask.", "2026-12-17 10:04:00+01:00 ASK scout 1: needs_owner", `2026-12-17 10:04:00+01:00 ASK scout 1 ${use("gpt-6.2-sol", "1.40M", 4)}`,
    "2026-12-17 10:04:01+01:00 ASK BLOCKED: The scout agent stopped with \"needs_owner\".", "2026-12-17 10:20:00+01:00 ASK START: Ask.", "2026-12-17 10:21:00+01:00 ASK scout 1: done", `2026-12-17 10:21:00+01:00 ASK scout 1 ${use("gpt-6.2-sol", "400k", 6)}`,
    "2026-12-17 10:40:00+01:00 ASK write-code 1: done",
    "2026-12-18 11:00:00+01:00 NEW START: New.", "2026-12-18 11:00:00+01:00 NEW scout 1 usage: no transcript, in 0k, out 0k, cache read 0k, cache write 0k", "2026-12-18 11:02:00+01:00 NEW scout 1: done",
    `2026-12-18 11:02:00+01:00 NEW scout 1 ${use("claude-sonnet-5-5", "145k", 2)}`, "2026-12-18 11:10:00+01:00 NEW write-code 1: done", "2026-12-18 11:20:00+01:00 NEW review 1: fail",
    "2026-12-18 11:30:00+01:00 NEW write-code 2: done", "2026-12-18 11:40:00+01:00 NEW BLOCKED: Not done after 3 tries.", "2026-12-18 11:41:00+01:00 NEW REPAIR-CODE",
    "2026-12-18 11:42:00+01:00 NEW CHANGE-LOCKED-TESTS", "2026-12-18 11:50:00+01:00 NEW write-code 1: done", "2026-12-18 11:51:00+01:00 REPAIR repair-gate 1: done",
  ].join("\n");
  assert.equal(scoutEval(log), [
    "gpt-6.2-sol: items 2 (done 1, blocked 0, open 1). Scout for each item: tries 1.5, minutes 10.0 (items with a time: 1), W 1.20M. Items with a scout needs_owner: 1. After the scout: more tries 0, blocks 0, repair-code 0, locked-test changes 0.",
    "claude-sonnet-5-5: items 1 (done 0, blocked 0, open 1). Scout for each item: tries 1.0, minutes 2.0 (items with a time: 1), W 145k. Items with a scout needs_owner: 0. After the scout: more tries 1, blocks 1, repair-code 1, locked-test changes 1.",
    "Items of claude-sonnet-5-5:",
    "- NEW: open. Scout: tries 1, minutes 2, W 145k, needs_owner 0. After the scout: more tries 1, blocks 1, repair-code 1, locked-test changes 1.",
  ].join("\n"));
});

test("steps: the harness waits for the items of a different session", () => {
  const r = makeRepo({ Cuts: ["CUT A cut."], Harness: ["TOOL A harness tool."] }, {});
  const path = join(r.root, "harness/config.json");
  writeFileSync(path, JSON.stringify({ ...JSON.parse(readFileSync(path, "utf8")), external: ["CUT"], sequence: ["Cuts", "Harness"] }));
  r.git("commit -q -am config");
  assert.match(r.step("start-next-item").wait, /^CUT/);
  move(r.root, "CUT", "done");
  r.git("add -A");
  r.git("commit -q -m cut");
  assert.equal(r.step("start-next-item").id, "TOOL");
});

test("steps: a step that stops before it saves its state puts its item back in open/", () => {
  const r = makeRepo(["FIRST First workflow."], {});
  assert.equal(r.step("start-next-item").id, "FIRST");
  assert.ok(existsSync(join(r.root, "plan/_process/scout/01-0010-FIRST/task.md")), "the folder of the item shows its step");
  rmSync(join(r.root, "harness/out/state.json"));
  const again = r.step("start-next-item");
  assert.equal(again.id, "FIRST");
  assert.equal(again.phase, "scout");
  assert.deepEqual(planItems(r.root).filter((it) => it.id === "FIRST").map((it) => it.dir), ["plan/_process/scout/01-0010-FIRST"], "one folder of the item, in the folder of its step");
});

// The gate command: one run of the suite, a second run only for flaky tests, and no run on a tree that passed.
const gates = [
  { name: "a failed test fails the gate, also with the old tag @flaky", spec: 'ONCE\n"@FIRST" "@flaky"', want: 1, log: /^$/ },
  { name: "a tree that passed does not run the suite again", spec: '"@FIRST"', want: 0, again: true, log: /^$/ },
  { name: "a failed test of another item that passes two reruns passes the gate with a flaky line", spec: 'ONCE\n"@FIRST"', item: "NEW", want: 0, failure: "  ✘  1 \\[page\\] › e2e/workflows/first\\.spec\\.ts:1:1 › e2e/workflows/first\\.spec\\.ts", log: /NEW: flaky: e2e\/workflows\/first\.spec\.ts:1 e2e\/workflows\/first\.spec\.ts\n.*BYPASS NEW full test run: the failed tests of other items passed two runs/ },
  { name: "a failed test of the item gets no rerun", spec: 'ONCE\n"@FIRST"', item: "FIRST", want: 1, log: /^$/, out: /The failed tests:\n- e2e\/workflows\/first\.spec\.ts:1 e2e\/workflows\/first\.spec\.ts\n {4}ERROR: needs a second run$/m },
  { name: "a failed test in a file that the change touches gets no rerun", spec: 'ONCE\n"@FIRST"', item: "NEW", touch: true, want: 1, log: /^$/ },
  ...[["prints no line", { gate: 1, silent: 0.05 }, "printed no line for 0\\.05 minutes"], ["passes its time limit", { gate: 0.05, silent: 1 }, "passed its time limit of 0\\.05 minutes"]].map(([what, timeoutMinutes, limit]) => ({
    name: `a suite that ${what} stops with each process of its tree, and the gate names the tests that did not end`, spec: 'HANG\n"@FIRST"', item: "NEW", config: { timeoutMinutes }, want: 1, log: /^$/,
    out: new RegExp(`a command of the full test run ${limit}, and the script stopped it: node check\\.mjs\\.[\\s\\S]*These tests did not end:\\n- rig::slow\\n- e2e\\/workflows\\/first\\.spec\\.ts:1 e2e\\/workflows\\/first\\.spec\\.ts$`, "m"),
    failures: "harness/out/NEW/failures-gate.txt", after: treeGone })),
  { name: "a fault of the checks stops the full test run before the browser tests, and harness/config.json runs the checks first", spec: '"@FIRST"', item: "NEW",
    config: { gate: ["node -e \"console.error('a test depends on a time under one second: e2e/x.ts:1'); process.exit(1)\"", "node check.mjs"] }, want: 1, log: /^$/,
    out: /a command of the full test run failed: node -e [\s\S]*\na test depends on a time under one second: e2e\/x\.ts:1$/m, failures: "harness/out/NEW/failures-gate.txt",
    after: (r) => {
      assert.equal(existsSync(join(r.root, "test-results/results.json")), false, "the browser tests did not run");
      assert.deepEqual(JSON.parse(readFileSync(join(HERE, "config.json"), "utf8")).gate, ["npm run test:checks", "CARGO_BUILD_WARNINGS=deny cargo clippy --workspace --all-targets", "npm run test:e2e"]);
    } },
  { name: "the gate keeps the order of stdout and stderr", spec: '"@FIRST"', config: { gate: ["node -e \"const say = (s, t) => setTimeout(() => s.write(t), t.length * 100); say(process.stdout, 'a\\n'); say(process.stderr, 'bb\\n'); say(process.stdout, 'ccc\\n'); setTimeout(() => process.exit(1), 500)\""] }, want: 1, log: /^$/, out: /^a\nbb\nccc$/m },
  { name: "a failed Rust test gives its panic and its crate, and its failure list stays", spec: '"@FIRST"', item: "NEW", files: { "harness/out/rust-fails": "always" }, config: { gate: ["node check.mjs", "node rust.mjs"] }, want: 1, log: /^$/,
    out: /The failed tests:\n- crates\/rig\/tests\/patch\.rs:7 patch_dimmer \(crate rig\)\n {4}assertion `left == right` failed\n {6}left: 0\n {5}right: 255$/m, failures: "harness/out/NEW/failures-gate.txt" },
  { name: "a failed Rust test of another item that passes two reruns passes the gate, and flaky.json has it", spec: '"@FIRST"', item: "NEW", files: { "harness/out/rust-fails": "once" }, config: { gate: ["node check.mjs", "node rust.mjs"] }, want: 0, failure: "test patch_dimmer \\.\\.\\. FAILED",
    log: /NEW: flaky: crates\/rig\/tests\/patch\.rs:7 patch_dimmer\n.*BYPASS NEW full test run/,
    after: (r) => {
      assert.deepEqual(JSON.parse(readFileSync(join(r.root, "harness/out/flaky.json"), "utf8")).map((f) => [f.item, f.test]), [["NEW", "crates/rig/tests/patch.rs:7 patch_dimmer"]]);
      assert.deepEqual(readFileSync(join(r.root, "harness/out/rust-ran"), "utf8").trim().split("\n").map((l) => JSON.parse(l).args), ["", "-p rig --test patch -- --exact patch_dimmer", "-p rig --test patch -- --exact patch_dimmer"]);
    } },
];
for (const c of gates) {
  test(`gate: ${c.name}`, () => {
    const r = makeRepo(["FIRST First workflow."], {});
    r.file("e2e/workflows/first.spec.ts", c.spec);
    if (c.config) r.config(c.config);
    r.git("add -A");
    r.git("commit -q -m spec");
    for (const [path, text] of Object.entries(c.files ?? {})) r.file(path, text);
    if (c.touch) r.file("e2e/workflows/first.spec.ts", `${c.spec}\n`);
    const out = r.run(c.item ? `gate --item ${c.item}` : "gate");
    assert.equal(out.status, c.want, out.stdout);
    if (c.out) assert.match(out.stdout, c.out);
    const runLog = existsSync(join(r.root, "harness/out/run.log")) ? readFileSync(join(r.root, "harness/out/run.log"), "utf8") : "";
    assert.match(runLog.trim(), c.log);
    if (c.failures) assert.equal(readFileSync(join(r.root, c.failures), "utf8"), `${out.stdout.trimEnd()}\n`, "the failure list stays");
    if (c.again) assert.match(r.run("gate").stdout, /already/);
    // The load average of the computer at the start and at the end of each command, and at each failed test: a value, with no limit.
    if (c.failure) {
      const gateLog = readFileSync(join(r.root, "harness/out/gate.log"), "utf8"), load = (when) => `The load average of the computer \\(1, 5, 15 min\\) ${when}: \\d+\\.\\d\\d \\d+\\.\\d\\d \\d+\\.\\d\\d`;
      assert.match(gateLog, new RegExp(`^\\$ node check\\.mjs\\n${load("at the start")}\\n`), gateLog);
      assert.match(gateLog, new RegExp(`^${c.failure}\\n${load("at this failure")}$`, "m"), gateLog);
      assert.match(gateLog, new RegExp(`^${load("at the end")}$`, "m"), gateLog);
    }
    c.after?.(r);
  });
}

// The gate of a push (DOCS-PUSH): a push that changes only the docs and the harness runs the harness tests and the browser tests that read a changed file.
// Each other push runs the full suite. A test that names a file only in a comment does not read it. The harness tests print no line for longer than the limit of silence.
const pushes = [
  { name: "a push that changes only the docs and the harness runs the harness tests and the browser tests that read a changed file", files: { "DECISIONS.md": "- Two.\n", "decisions/fx.md": "- Three.\n", "PLAN-HISTORY.md": "- Old.\n", "harness/prompts/scout.md": "Scout.\n", "README.md": "# Readme\n" }, docs: true, ran: ["e2e/workflows/decisions.spec.ts"] },
  { name: "a push that changes only the plan runs no browser test that names the plan in a comment", files: { "plan/sections/01.md": "## 1. Workflows\n\nNew text.\n" }, docs: true, ran: null },
  { name: "a push that changes only the plan, with an item in plan/_process/ and no step, fails", files: { "plan/_process/scout/01-0010-FIRST/task.md": "First workflow.\n", "plan/open/01-0010-FIRST/task.md": null }, want: 1, out: /^ERROR: only the item of the step that runs is in plan\/_process\/\. These items are there too: FIRST\.$/m },
  { name: "a push that also changes code runs the full suite", files: { "DECISIONS.md": "- Two.\n", "ui/main.ts": "x" }, docs: false, ran: ["e2e/workflows/decisions.spec.ts", "e2e/workflows/first.spec.ts"] },
];
for (const c of pushes) {
  test(`gate: ${c.name}`, () => {
    const r = makeRepo(["FIRST First workflow."], {});
    const path = join(r.root, "harness/config.json");
    r.file("harness/config.json", JSON.stringify({ ...JSON.parse(readFileSync(path, "utf8")), timeoutMinutes: { gate: 1, silent: 0.02 }, docsGate: ["node -e \"setTimeout(() => require('fs').writeFileSync('harness/out/docs-ran', ''), 2000)\""] }));
    r.file("DECISIONS.md", "- One.\n");
    r.file("e2e/workflows/decisions.spec.ts", 'DECISIONS.md\n"@FIRST"');
    r.file("e2e/workflows/first.spec.ts", '// PLAN.md\n"@FIRST"');
    r.git("add -A");
    r.git("commit -q -m specs");
    r.git("push -q origin main");
    for (const [file, text] of Object.entries(c.files)) r.file(file, text);
    r.git("add -A");
    r.git("commit -q -m change");
    const out = r.run("gate");
    assert.equal(out.status, c.want ?? 0, out.stdout);
    if (c.want) return assert.match(out.stdout, c.out);
    assert.equal(existsSync(join(r.root, "harness/out/docs-ran")), c.docs);
    const results = join(r.root, "test-results/results.json");
    assert.deepEqual(existsSync(results) ? JSON.parse(readFileSync(results, "utf8")).suites[0].specs.map((x) => x.file).sort() : null, c.ran);
    const runLog = existsSync(join(r.root, "harness/out/run.log")) ? readFileSync(join(r.root, "harness/out/run.log"), "utf8") : "";
    assert.equal(/test run: the push changes only .*, not the full test run\./.test(runLog), c.docs, runLog);
    assert.match(r.run("gate").stdout, /already/, "the tree passed");
  });
}

// A run.lock of a process that is not alive goes away with a line in run.log. A lock of a live process stops the run.
const locks = [
  { name: "of a process that is not alive is removed, and the run goes on", pid: () => spawnSync("node", ["-e", ""]).pid, gone: true },
  { name: "of a live process stops the run", pid: () => process.pid, gone: false },
];
for (const c of locks) {
  test(`build-plan: a run.lock ${c.name}`, () => {
    const r = makeRepo({ Harness: ["TOOL A harness tool."] }, { "write-code": [{ files: { tool: "x" } }], review: [pass] });
    const pid = c.pid();
    r.file("harness/out/run.lock", String(pid));
    const active = { run: "active", type: "start", item: "TOOL" };
    if (!c.gone) r.file("harness/out/events.jsonl", JSON.stringify(active) + "\n");
    const out = r.run("build-plan --once");
    if (!c.gone) assert.deepEqual(readEvents(r), [active], "a second run must not end the active run");
    const runLog = existsSync(join(r.root, "harness/out/run.log")) ? readFileSync(join(r.root, "harness/out/run.log"), "utf8") : "";
    assert.equal(r.plan().TOOL, c.gone);
    assert.equal(runLog.includes(`run.lock removed: its process ${pid} is not alive`), c.gone);
    if (!c.gone) { assert.equal(out.status, 2); assert.match(out.stderr, new RegExp(`names the process ${pid}`)); }
  });
}

const config = { first: ["CUT", "LICENSE", "TOOL", "FIRST"], sequence: ["Workflows"], before: { SCRIPTS: "FX", NIGHTLY: "NIGHT" }, owner: ["NIGHT"] };
// A name that ends with ! is done. A name that starts with a space is a slice of the item above it. Words after the name are the text.
const plan = (sections) => Object.entries(sections).flatMap(([section, ids]) => {
  let parent = null;
  return ids.map((id) => {
    const [n, ...words] = id.trim().split(" "), name = n.replace("!", "");
    if (!id.startsWith(" ")) parent = name;
    return { id: name, done: n.endsWith("!"), text: words.join(" ") || "text", section, parent: id.startsWith(" ") ? parent : null };
  });
});
const order = [
  { name: "the first list comes before the workflows", sections: { Cuts: ["CUT"], Harness: ["TOOL"], Workflows: ["FIRST", "SECOND"] }, want: "CUT" },
  { name: "the workflows follow the order of the file", sections: { Cuts: ["CUT!"], Harness: ["TOOL!"], Workflows: ["FIRST!", "SETUP", "SECOND"] }, want: "SETUP" },
  { name: "an item that must come before a workflow comes first", sections: { Workflows: ["FIRST!", "FX"], Rounds: ["SCRIPTS"] }, want: "SCRIPTS" },
  { name: "a slice comes before the next item", sections: { Workflows: ["FIRST!", "CUE", " CUE-REC!", " CUE-PLAY", "FADE"] }, want: "CUE-PLAY" },
  { name: "the run stops at the item of the owner", sections: { Harness: ["NIGHTLY!"], Workflows: ["FIRST!", "NIGHT", "TIMELINE"] }, want: "owner: NIGHT" },
  { name: "the item before the night comes first", sections: { Harness: ["NIGHTLY"], Workflows: ["FIRST!", "NIGHT"] }, want: "NIGHTLY" },
  { name: "a blocked item does not stop the run", sections: { Workflows: ["FIRST!", "SECOND", "THIRD"] }, blocked: ["SECOND"], want: "THIRD" },
  { name: "a blocked parent stops its slices", sections: { Workflows: ["FIRST!", "CUE", " CUE-REC"] }, blocked: ["CUE"], want: "blocked: CUE" },
  { name: "a blocked slice stops the slices of the same parent", sections: { Workflows: ["FIRST!", "CUE", " CUE-REC", " CUE-PLAY", "FADE"] }, blocked: ["CUE-REC"], want: "FADE" },
  { name: "an item that the plan orders after a blocked item waits", sections: { Workflows: ["FIRST!", "FX", "LAST"], Rounds: ["SCRIPTS"] }, blocked: ["SCRIPTS"], want: "LAST" },
  { name: "an item whose text names a blocked item waits", sections: { Workflows: ["FIRST!", "SECOND", "THIRD After SECOND.", "FOURTH"] }, blocked: ["SECOND"], want: "FOURTH" },
  { name: "a blocked item does not take the run past the item of the owner", sections: { Workflows: ["FIRST!", "SECOND", "NIGHT", "TIMELINE"] }, blocked: ["SECOND"], want: "owner: NIGHT" },
  { name: "2 blocked items stop the run", sections: { Workflows: ["FIRST!", "SECOND", "THIRD", "FOURTH"] }, blocked: ["SECOND", "THIRD"], want: "blocked: SECOND, THIRD" },
];
for (const c of order) {
  test(`next item: ${c.name}`, () => {
    const n = nextItem(plan(c.sections), config, c.blocked);
    assert.equal(n.item?.id ?? n.stop, c.want);
  });
}

const ctx = (role, mayChangeGate = false, tooling = []) => ({ role, root: "/repo", item: "CUE-RECORD", testDir: "e2e/workflows", mayChangeGate, gateScripts: ["package.json", "scripts/e2e-run.mjs", "scripts/pre-push"], tooling });
const tools = [
  { name: "no agent pushes", role: "write-code", tool: "Bash", input: { command: "git push origin main" }, refused: true },
  { name: "no agent commits", role: "write-code", tool: "Bash", input: { command: "cd x && git commit -m a" }, refused: true },
  { name: "no agent commits in a different folder", role: "write-code", tool: "Bash", input: { command: 'git -C "/repo copy" commit -m a' }, refused: true },
  { name: "no agent pushes with no hooks", role: "write-code", tool: "Bash", input: { command: "git -c core.hooksPath=/dev/null push origin main" }, refused: true },
  { name: "an agent reads the log of a different folder", role: "write-code", tool: "Bash", input: { command: "git -C /repo log --oneline -3" }, refused: false },
  { name: "no agent runs the e2e suite", role: "write-code", tool: "Bash", input: { command: "npm run test:e2e 2>&1 | tail -5" }, refused: true },
  { name: "no agent runs npm test", role: "repair-gate", tool: "Bash", input: { command: "npm test" }, refused: true },
  { name: "no agent runs the Rust tests of the workspace", role: "write-code", tool: "Bash", input: { command: "cargo test --workspace -q" }, refused: true },
  { name: "no agent runs clippy on the workspace", role: "write-code", tool: "Bash", input: { command: "cargo clippy --workspace --all-targets -- -D warnings" }, refused: true },
  { name: "no agent runs all Playwright tests", role: "write-tests", tool: "Bash", input: { command: "npx playwright test > out.txt" }, refused: true },
  { name: "an agent runs the tests of its item", role: "write-code", tool: "Bash", input: { command: "npx playwright test e2e/workflows/fixture-options.spec.ts --grep @FIXT-HOME" }, refused: false },
  { name: "an agent runs the module tests of one crate", role: "write-code", tool: "Bash", input: { command: "cargo test -p engine-server --test patch" }, refused: false },
  { name: "an agent reads the history", role: "write-code", tool: "Bash", input: { command: "git log --oneline -5 && git diff" }, refused: false },
  { name: "the build agent does not change a test", role: "write-code", tool: "Edit", input: { file_path: "/repo/e2e/workflows/record-a-cue.spec.ts" }, refused: true },
  { name: "the build agent does not change a helper of the tests", role: "write-code", tool: "Edit", input: { file_path: "/repo/e2e/engine.ts" }, refused: true },
  { name: "the build agent does not change the Playwright configuration", role: "repair-gate", tool: "Edit", input: { file_path: "/repo/playwright.config.ts" }, refused: true },
  { name: "the build agent does not change a gate script", role: "write-code", tool: "Write", input: { file_path: "/repo/scripts/e2e-run.mjs" }, refused: true },
  { name: "a harness item can change a gate script", role: "write-code", gate: true, tool: "Edit", input: { file_path: "/repo/package.json" }, refused: false },
  { name: "the build agent changes the code", role: "write-code", tool: "Write", input: { file_path: "/repo/crates/engine/src/cue.rs" }, refused: false },
  { name: "the test agent writes a test", role: "write-tests", tool: "Write", input: { file_path: "/repo/e2e/workflows/record-a-cue.spec.ts" }, refused: false },
  { name: "the change-locked-tests agent changes a locked test", role: "change-locked-tests", tool: "Edit", input: { file_path: "/repo/e2e/workflows/add-a-ddp-output.spec.ts" }, refused: false },
  { name: "the change-locked-tests agent does not write the implementation", role: "change-locked-tests", tool: "Edit", input: { file_path: "/repo/ui/src/main.tsx" }, refused: true },
  { name: "the test agent of a test item changes the test tooling that the item names", role: "write-tests", tooling: ["playwright.config.ts", "scripts/e2e-run.mjs"], tool: "Edit", input: { file_path: "/repo/scripts/e2e-run.mjs" }, refused: false },
  { name: "the test agent of a test item does not change the test tooling that the item does not name", role: "write-tests", tooling: ["scripts/e2e-run.mjs"], tool: "Edit", input: { file_path: "/repo/scripts/check-timing.mjs" }, refused: true },
  { name: "the test agent adds a decision", role: "write-tests", tool: "Edit", input: { file_path: "/repo/DECISIONS.md" }, refused: false },
  { name: "the test agent adds a decision to a topic file", role: "write-tests", tool: "Edit", input: { file_path: "/repo/decisions/fx.md" }, refused: false },
  { name: "a worker does not change plan/", role: "write-code", tool: "Write", input: { file_path: "/repo/plan/open/03-0010-FIRST/task.md" }, refused: true },
  { name: "the scout writes its report and its notes in harness/out", role: "scout", tool: "Write", input: { file_path: "/repo/harness/out/scout/NOTES.md" }, refused: false },
  { name: "the test agent adds a term to the glossary", role: "write-tests", tool: "Edit", input: { file_path: "/repo/GLOSSARY.md" }, refused: false },
  { name: "the test agent does not write the implementation", role: "write-tests", tool: "Edit", input: { file_path: "/repo/ui/src/main.tsx" }, refused: true },
  { name: "the test agent writes a Rust test", role: "write-tests", tool: "Edit", input: { file_path: "/repo/crates/engine-server/tests/show.rs" }, refused: false },
  { name: "the build agent does not change a Rust test", role: "write-code", tool: "Edit", input: { file_path: "/repo/crates/engine-server/tests/show.rs" }, refused: true },
  { name: "the test agent adds a mutant to the exclude list of the mutation tests", role: "change-locked-tests", tool: "Edit", input: { file_path: "/repo/.cargo/mutants.toml" }, refused: false },
  { name: "the build agent does not change the exclude list of the mutation tests", role: "write-code", tool: "Edit", input: { file_path: "/repo/.cargo/mutants.toml" }, refused: true },
  { name: "the review agent changes no file", role: "review", tool: "Edit", input: { file_path: "/repo/ui/src/main.tsx" }, refused: true },
  { name: "the review agent writes its answer file", role: "review", tool: "Write", input: { file_path: "/repo/harness/out/CUE-RECORD/review-answer.json" }, refused: false },
  { name: "no agent writes the state of the harness", role: "write-code", tool: "Write", input: { file_path: "/repo/harness/out/state.json" }, refused: true },
  { name: "no agent changes the harness", role: "write-code", tool: "Edit", input: { file_path: "/repo/harness/run.mjs" }, refused: true },
  { name: "a harness item can change the gate command", role: "write-code", gate: true, tool: "Edit", input: { file_path: "/repo/harness/config.json" }, refused: false },
  { name: "no agent writes outside the repository", role: "write-code", tool: "Write", input: { file_path: "/Users/someone/notes.txt" }, refused: true },
  { name: "no agent makes a worktree", role: "scout", tool: "Bash", input: { command: "git worktree add ../bossy-copy main" }, refused: true },
  { name: "no agent makes a branch", role: "write-tests", tool: "Bash", input: { command: "git branch wip/try" }, refused: true },
  { name: "no agent copies the repository beside it", role: "write-code", tool: "Bash", input: { command: "rsync -a ./ ../bossylights-copy/" }, refused: true },
  { name: "no agent copies a file to a temporary folder", role: "write-code", tool: "Bash", input: { command: "cd ui && cp -r /repo/crates/engine /tmp/engine 2>&1" }, refused: true },
  { name: "no agent makes a read copy in harness/out", role: "write-tests", tool: "Bash", input: { command: "cp DECISIONS.md harness/out/CUE-RECORD/" }, refused: true },
  { name: "no agent moves a file out of the repository", role: "write-code", tool: "Bash", input: { command: "ls && mv e2e/old.ts ~/old.ts" }, refused: true },
  { name: "an agent moves a file inside the repository", role: "write-code", tool: "Bash", input: { command: "mv ui/src/a.ts ui/src/b.ts" }, refused: false },
  { name: "an agent copies its scratch file inside harness/out", role: "write-tests", tool: "Bash", input: { command: "cp harness/out/CUE-RECORD/a.png harness/out/CUE-RECORD/b.png" }, refused: false },
];
for (const c of tools) {
  test(`hook: ${c.name}`, () => assert.equal(refuse(ctx(c.role, c.gate, c.tooling), c.tool, c.input) !== null, c.refused));
}

// The usage of a step: Claude Code transcripts with subagents, a GitHub Copilot session (the scout), and the orchestrator.
const prompt = "harness/out/FIRST/write-code-prompt.md";
const said = (at, content) => ({ type: "user", timestamp: at, message: { content } });
const tool = (name, input) => ({ type: "tool_use", name, input });
const answered = (at, id, model, out, content = []) => ({ type: "assistant", timestamp: at, message: { id, model, content, usage: { input_tokens: 1, output_tokens: out, cache_read_input_tokens: 100, cache_creation_input_tokens: 10 } } });
const scoutCall = (at, id, out, model = "gemini-4-neon") => ({ type: "session.usage_record", timestamp: at, id, data: { usage: { model, copilotUsage: { tokenDetails: [{ tokenType: "input", tokenCount: 1000 }, { tokenType: "cache_read", tokenCount: 20000 }, { tokenType: "cache_write", tokenCount: 0 }, { tokenType: "output", tokenCount: out }] } } } });
const usages = [
  {
    name: "the sessions that got the prompt of the step, and their subagents, since the step started",
    files: {
      "claude/worker.jsonl": [answered("2026-12-11T05:00:00Z", "old", "claude-opus-5-5", 9000), said("2026-12-11T06:00:00Z", `Read the file \`${prompt}\``),
        answered("2026-12-11T06:01:00Z", "a", "claude-opus-5-5", 300, [tool("Read", { file_path: "decisions/fx.md" })]), answered("2026-12-11T06:01:00Z", "a", "claude-opus-5-5", 300, [tool("Bash", { command: "git log --oneline -8" })]),
        answered("2026-12-11T06:02:00Z", "d", "claude-opus-5-5", 0, [tool("Edit", { file_path: "ui/src/main.tsx" })]), answered("2026-12-11T06:03:00Z", "e", "claude-opus-5-5", 0, [tool("Read", { file_path: "ui/src/main.tsx" })])],
      "claude/worker/subagents/agent-1.jsonl": [answered("2026-12-11T06:02:00Z", "b", "claude-sonnet-5-5", 200)],
      "claude/orchestrator.jsonl": [said("2026-12-11T06:00:00Z", [{ type: "tool_result", content: prompt }]), answered("2026-12-11T06:01:00Z", "c", "claude-opus-5-5", 5000)],
    },
    get: (dir) => usage({ claude: join(dir, "claude"), copilot: join(dir, "copilot") }, prompt, "2026-12-11T05:30:00Z"),
    want: { models: ["claude-opus-5-5", "claude-sonnet-5-5"], calls: 3, agentCalls: 1, input: 4, output: 500, cacheRead: 400, cacheWrite: 40, ctxMax: 111, prologue: 1, W: 2574 },
  },
  {
    name: "the GitHub Copilot session of the scout that got the prompt of the step, with the calls of another model as calls of agents",
    files: {
      "copilot/scout/events.jsonl": [{ type: "session.start", timestamp: "2026-12-11T04:00:00Z", data: { selectedModel: "gemini-4-neon" } }, scoutCall("2026-12-11T05:00:00Z", "old", 9000),
        { type: "user.message", timestamp: "2026-12-11T06:00:00Z", data: { content: `Read the file \`${prompt}\`` } }, { type: "session.model_change", timestamp: "2026-12-11T06:00:30Z", data: { source: "agent", newModel: "mai-code-2-flash" } },
        scoutCall("2026-12-11T06:00:40Z", "a1", 50, "mai-code-2-flash"), scoutCall("2026-12-11T06:01:00Z", "s1", 100), scoutCall("2026-12-11T06:02:00Z", "s2", 300)],
      "copilot/other/events.jsonl": [scoutCall("2026-12-11T06:01:00Z", "x", 100)],
    },
    get: (dir) => usage({ claude: join(dir, "claude"), copilot: join(dir, "copilot") }, prompt, "2026-12-11T05:30:00Z"),
    want: { models: ["gemini-4-neon", "mai-code-2-flash"], calls: 2, agentCalls: 1, input: 3000, output: 450, cacheRead: 60000, cacheWrite: 0, ctxMax: 21000, prologue: 0, W: 8250 },
  },
  {
    name: "the orchestrator: a session that runs the harness and did not get the prompt",
    files: {
      "claude/worker.jsonl": [said("2026-12-11T06:00:00Z", `Read the file \`${prompt}\``), answered("2026-12-11T06:01:00Z", "a", "claude-opus-5-5", 300, [tool("Bash", { command: "node harness/run.mjs status" })])],
      "claude/orchestrator.jsonl": [answered("2026-12-11T06:00:00Z", "o1", "claude-opus-5-5", 100, [tool("Bash", { command: "node harness/run.mjs check-answer > harness/out/last.json" })]), answered("2026-12-11T06:30:00Z", "o2", "claude-opus-5-5", 100)],
      "claude/other.jsonl": [answered("2026-12-11T06:01:00Z", "x", "claude-opus-5-5", 100, [tool("Bash", { command: "ls" })])],
    },
    get: (dir) => orchestratorUsage(join(dir, "claude"), prompt, "2026-12-11T05:30:00Z"),
    want: { models: ["claude-opus-5-5"], calls: 2, agentCalls: 0, input: 2, output: 200, cacheRead: 200, cacheWrite: 20, ctxMax: 111, prologue: 0, W: 1037 },
  },
];
for (const c of usages) {
  test(`usage: ${c.name}`, () => {
    const dir = mkdtempSync(join(tmpdir(), "transcripts-"));
    for (const [path, list] of Object.entries(c.files)) { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), list.map((e) => JSON.stringify(e)).join("\n")); }
    assert.deepEqual(c.get(dir), c.want);
  });
}

const tags = [
  { name: "a tag in a list covers the item", text: 'test("a", { tag: ["@OUT-DDP", "@PATCH-DIMMER"] }, f)', id: "PATCH-DIMMER", want: true },
  { name: "a longer name does not cover the shorter one", text: 'test("a", { tag: "@OUT-DDP-FIND" }, f)', id: "OUT-DDP", want: false },
];
for (const c of tags) {
  test(`tags: ${c.name}`, () => assert.equal(covers(c.text, c.id), c.want));
}

// README.md has the diagram that harness/flow.mjs makes from harness/run.mjs and harness/config.json. After a change of the harness, run `node harness/flow.mjs`.
test("readme: README.md has the diagram of the harness that harness/flow.mjs makes", () => {
  const readme = readFileSync(README, "utf8");
  assert.equal(readme.slice(readme.indexOf(FLOW_START), readme.indexOf(FLOW_END) + FLOW_END.length), flowBlock(), "README.md has an old diagram of the harness. Run node harness/flow.mjs.");
});
