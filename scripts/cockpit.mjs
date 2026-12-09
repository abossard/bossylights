// Writes the cockpit, docs/design/axiomatic/cockpit.md, from the design matrix, proof.json and the result files
// of the test runs (docs/design/cockpit.md). It runs no test: scripts/cockpit-run.mjs does.
// Exit 1 on a problem: then it writes no cockpit.
// Usage: node scripts/cockpit.mjs [--root DIR]
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { classify, problems } from "./check-matrix.mjs";

const AXIOMATIC = "docs/design/axiomatic";
const FILES = {
  runs: "target/cockpit/runs.json",
  model: "target/tlc-slice.txt",
  contract: "target/contract.xml",
  simulation: "target/cockpit/simulation.log",
  mutants: "target/cockpit/mutants/mutants.out/outcomes.json",
  app: "test-results/results.json",
};
const LEVELS = ["Spec", "Model", "Contract", "Simulation", "Mutants", "App", "Rig"];
const KEYS = { Model: "model", Contract: "contract", Simulation: "simulation", Mutants: "mutants", App: "app", Rig: "rig" };

const xmlText = (s) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

/** Tests of a node:test JUnit file as [{ name, passed }]. */
const junitTests = (xml) =>
  [...xml.matchAll(/<testcase\s([^>]*?)(\/>|>([\s\S]*?)<\/testcase>)/g)].map(([, attrs, , body = ""]) => ({
    name: xmlText(/name="([^"]*)"/.exec(attrs)?.[1] ?? ""),
    passed: !/\sfailure="/.test(` ${attrs}`) && !/<(failure|skipped)\b/.test(body),
  }));

/** Tests of a cargo test log as [{ name, passed }]. */
const cargoTests = (log) => [...log.matchAll(/^test (\S+) \.\.\. (ok|FAILED|ignored)/gm)].map(([, name, r]) => ({ name, passed: r === "ok" }));

/** Tests of a Playwright JSON report as [{ name, passed }]. */
const playwrightTests = (report) => {
  const specs = (suite) => [...(suite.specs ?? []), ...(suite.suites ?? []).flatMap(specs)];
  return (report.suites ?? []).flatMap(specs).map((s) => ({ name: s.title, passed: s.ok && s.tests.some((t) => t.status !== "skipped") }));
};

/** Mutants of a cargo-mutants outcomes file as [{ name: function name, summary }]. */
const mutantsOf = (outcomes) =>
  outcomes.outcomes.filter((o) => typeof o.scenario === "object").map((o) => ({ name: o.scenario.Mutant.function?.function_name ?? "", summary: o.summary }));

const modelNames = (cfg) => new Set(cfg.match(/^\s+[A-Za-z]\w*$/gm)?.map((s) => s.trim()) ?? []);

/** A cell: { state: "pass" | "fail" | "none" | "no run", text }. */
const none = { state: "none", text: "none" };
const noRun = { state: "no run", text: "no run" };
const countCell = (matched) => {
  const failed = matched.filter((t) => !t.passed).length;
  return failed ? { state: "fail", text: `fail ${failed} of ${matched.length}` } : { state: "pass", text: `pass ${matched.length}` };
};

/** The cell of one DP at one test level, and the problems of its names. */
const testCell = (dp, key, names, tests, file) => {
  if (!names?.length) return { cell: none, found: [] };
  if (!tests) return { cell: noRun, found: [] };
  const found = names.filter((n) => !tests.some((t) => t.name.includes(n))).map((n) => `${dp} ${key}: "${n}" matches no test in ${file}`);
  return { cell: countCell(tests.filter((t) => names.some((n) => t.name.includes(n)))), found };
};

const modelCell = (dp, names, tlc, known) => {
  if (!names?.length) return { cell: none, found: [] };
  const found = names.filter((n) => !known.has(n)).map((n) => `${dp} model: ${n} is not in model/Slice.cfg`);
  if (tlc === undefined) return { cell: noRun, found };
  return { cell: tlcPassed(tlc) ? { state: "pass", text: `pass ${names.length}` } : { state: "fail", text: "fail" }, found };
};

const mutantCell = (dp, names, mutants, file) => {
  if (!names?.length) return { cell: none, found: [] };
  if (!mutants) return { cell: noRun, found: [] };
  const found = names.filter((n) => !mutants.some((m) => m.name.includes(n))).map((n) => `${dp} mutants: "${n}" matches no mutant in ${file}`);
  const ran = mutants.filter((m) => names.some((n) => m.name.includes(n)) && (m.summary === "CaughtMutant" || m.summary === "MissedMutant"));
  const missed = ran.filter((m) => m.summary === "MissedMutant").length;
  return { cell: missed ? { state: "fail", text: `fail ${missed} of ${ran.length}` } : { state: "pass", text: `pass ${ran.length}` }, found };
};

const tlcPassed = (tlc) => tlc.includes("Model checking completed. No error has been found.");

/** The highest level that passes with each level below it, or "none". */
const reached = (cells) => {
  const at = cells.findIndex((c) => c.state !== "pass");
  return at === 0 ? "none" : LEVELS[(at < 0 ? cells.length : at) - 1];
};

const when = (mtime) => (mtime ? `${mtime.toISOString().slice(0, 16).replace("T", " ")} UTC` : "no run");

/** The cockpit as { problems, markdown }. `results`: the parsed result files, undefined when a file is not there. */
const cockpit = ({ matrix, frIds, proof, cfg, results, times }) => {
  const found = problems(matrix, frIds).map((p) => `matrix: ${p}`);
  const leaves = matrix.blocks.filter((b) => b.parent);
  const leafIds = new Set(leaves.flatMap((b) => b.dps.map(([id]) => id)));
  for (const [dp, levels] of Object.entries(proof)) {
    if (dp === "about") continue;
    if (!leafIds.has(dp)) found.push(`proof.json names ${dp}, which is not a DP of the matrix`);
    for (const key of Object.keys(levels)) if (!Object.values(KEYS).includes(key)) found.push(`${dp}: ${key} is not an evidence level`);
  }
  const known = modelNames(cfg ?? "");
  const tests = {
    contract: results.contract,
    simulation: results.simulation && results.contract ? [...results.simulation, ...results.contract] : undefined,
    app: results.app,
  };
  const rowOf = (block, i) => {
    const [fr, text] = block.frs[i];
    const dp = block.dps[i][0];
    const p = proof[dp] ?? {};
    const spec = classify(block).kind !== "coupled" ? { state: "pass", text: "pass" } : { state: "fail", text: "fail" };
    const parts = [
      modelCell(dp, p.model, results.model, known),
      testCell(dp, "contract", p.contract, tests.contract, FILES.contract),
      testCell(dp, "simulation", p.simulation, tests.simulation, `${FILES.simulation} and ${FILES.contract}`),
      mutantCell(dp, p.mutants, results.mutants, FILES.mutants),
      testCell(dp, "app", p.app, tests.app, FILES.app),
      { cell: none, found: [] },
    ];
    const cells = [spec, ...parts.map((x) => x.cell)];
    return { fr, text, dp, cells, found: parts.flatMap((x) => x.found), reached: reached(cells) };
  };
  const rows = leaves.flatMap((b) => b.frs.map((_, i) => rowOf(b, i)));
  found.push(...rows.flatMap((r) => r.found));

  const top = matrix.blocks.find((b) => !b.parent);
  const lowest = (dp) => {
    const levels = rows.filter((r) => leaves.find((b) => b.parent === dp)?.dps.some(([id]) => id === r.dp)).map((r) => LEVELS.indexOf(r.reached));
    return levels.length ? (LEVELS[Math.min(...levels)] ?? "none") : "none";
  };
  const testCount = (list) => (list ? countCell(list).text : "no run");
  const named = Object.values(proof).flatMap((p) => p.mutants ?? []);
  const mutantScore = (mutants) => {
    if (!mutants) return "no run";
    const slice = mutants.filter((m) => named.some((n) => m.name.includes(n)));
    const [caught, missed, unviable, timeouts] = ["CaughtMutant", "MissedMutant", "Unviable", "Timeout"].map((s) => slice.filter((m) => m.summary === s).length);
    const score = caught + missed ? Math.round((100 * caught) / (caught + missed)) : 0;
    return `${score}%: ${caught} caught, ${missed} missed, ${unviable} unviable, ${timeouts} timeouts`;
  };
  const tlcText = (tlc) => {
    if (tlc === undefined) return "no run";
    const states = [...tlc.matchAll(/([\d,]+) distinct states found/g)].at(-1)?.[1].replaceAll(",", "");
    const depth = /The depth of the complete state graph search is (\d+)/.exec(tlc)?.[1];
    return `${tlcPassed(tlc) ? "pass" : "fail"}${states ? `: ${Number(states).toLocaleString("en")} states, depth ${depth}` : ""}`;
  };
  const npm = results.runs?.["npm test"];
  const sources = [
    ["npm test", npm ? `${npm.exit === 0 ? "pass" : `fail, exit ${npm.exit}`}, ${Math.round(npm.seconds / 60)} min` : "no run", FILES.runs, npm ? when(new Date(npm.started)) : "no run"],
    ["Contract tests", testCount(results.contract), FILES.contract, when(times.contract)],
    ["Model check", tlcText(results.model), FILES.model, when(times.model)],
    ["Simulation harness", testCount(results.simulation), FILES.simulation, when(times.simulation)],
    ["Mutation score", mutantScore(results.mutants), FILES.mutants, results.outcomes ? when(new Date(results.outcomes.end_time)) : "no run"],
    ["App tests", testCount(results.app), FILES.app, when(times.app)],
  ];
  const markdown = [
    "# Cockpit",
    "",
    "Made by `npm run cockpit` from `matrix.json`, `proof.json` and the result files. Do not change it by hand. [cockpit.md](../cockpit.md) tells how.",
    "",
    "## Latest results",
    "",
    "| Result | Value | Source | When |",
    "|---|---|---|---|",
    ...sources.map(([what, value, file, at]) => `| ${what} | ${value} | \`${file}\` | ${at} |`),
    "",
    "## Level 1",
    "",
    "| FR | DP | Reached |",
    "|---|---|---|",
    ...top.frs.map(([fr, text], i) => `| ${fr} ${text} | ${top.dps[i][0]} | ${lowest(top.dps[i][0])} |`),
    "",
    "## Level 2",
    "",
    `| FR | DP | ${LEVELS.join(" | ")} | Reached |`,
    `|---|---|${LEVELS.map(() => "---").join("|")}|---|`,
    ...rows.map((r) => `| ${r.fr} ${r.text} | ${r.dp} | ${r.cells.map((c) => c.text).join(" | ")} | ${r.reached} |`),
    "",
  ].join("\n");
  return { problems: found, markdown };
};

const main = () => {
  const at = process.argv.indexOf("--root");
  const root = at > 0 ? process.argv[at + 1] : fileURLToPath(new URL("..", import.meta.url));
  const path = (file) => join(root, file);
  const read = (file) => (existsSync(path(file)) ? readFileSync(path(file), "utf8") : undefined);
  const json = (file) => (read(file) === undefined ? undefined : JSON.parse(read(file)));
  const fr = json(`${AXIOMATIC}/fr.json`);
  const outcomes = json(FILES.mutants);
  const results = {
    runs: json(FILES.runs),
    model: read(FILES.model),
    contract: read(FILES.contract) === undefined ? undefined : junitTests(read(FILES.contract)),
    simulation: read(FILES.simulation) === undefined ? undefined : cargoTests(read(FILES.simulation)),
    outcomes,
    mutants: outcomes && mutantsOf(outcomes),
    app: json(FILES.app) && playwrightTests(json(FILES.app)),
  };
  const times = Object.fromEntries(Object.entries(FILES).map(([k, f]) => [k, existsSync(path(f)) ? statSync(path(f)).mtime : undefined]));
  const out = cockpit({
    matrix: json(`${AXIOMATIC}/matrix.json`),
    frIds: fr.fr.filter((f) => f.status === "owner" || f.status === "principle").map((f) => f.id),
    proof: json(`${AXIOMATIC}/proof.json`),
    cfg: read("model/Slice.cfg"),
    results,
    times,
  });
  for (const p of out.problems) console.error(`problem: ${p}`);
  if (out.problems.length) return void (process.exitCode = 1);
  writeFileSync(path(`${AXIOMATIC}/cockpit.md`), out.markdown);
  console.log(`wrote ${AXIOMATIC}/cockpit.md`);
};

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
