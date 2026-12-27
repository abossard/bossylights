#!/usr/bin/env node
// The diagram of the harness in harness/README.md. The script reads the steps and their transitions from the code of harness/run.mjs
// (the start of an item in next(), the checks of each step in done()) and the values from harness/config.json.
// `node harness/flow.mjs` writes the diagram into harness/README.md between the two marks. The harness tests fail when harness/README.md has a different diagram.

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { WORKER } from "./run.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
export const README = join(HERE, "README.md");
export const FLOW_START = "<!-- harness flow: start. node harness/flow.mjs writes this part. -->";
export const FLOW_END = "<!-- harness flow: end -->";

const PHASES = Object.keys(WORKER);
const id = (name) => name.replaceAll("-", "_");
/** The lines of the block that starts with the line `head`, up to the first line `end` with the same indent. */
function body(lines, head, end) {
  const from = lines.indexOf(head);
  if (from < 0) throw new Error(`harness/run.mjs has no line "${head.trim()}". Change harness/flow.mjs.`);
  return lines.slice(from + 1, lines.indexOf(end, from));
}
/** The words of the conditions: the kind of item, or the value of a status or a cause. Null when a part has no words. */
function words(conditions) {
  const parts = conditions.flatMap((c) => c.split(" && ")).filter((p) => !/s\.phase === /.test(p));
  const word = (p) => (p === "testOnly(id)" ? "test item" : p === "rework(id)" ? "re-implementation" : /^[\w?.]+ === "([a-z_]+)"$/.exec(p)?.[1].replaceAll("_", " ") ?? null);
  return parts.length && parts.every(word) ? parts.map(word).join(", ") : null;
}

/** The transitions of the code: { from, to, label, repair }. */
function transitions(source) {
  const lines = source.split("\n"), done = body(lines, "  function done() {", "  }");
  const edges = [], add = (from, to, label, repair = false) => from !== to && edges.push({ from, to, label, repair });
  // One unit for each check of done(): a block or a line `if (<condition>) ...` at the first indent, and the helper checkCode().
  const units = [{ phases: ["check"], cond: [], text: body(done, "    const checkCode = () => {", "    };").join("\n") }];
  let last = 0;
  done.forEach((line, i) => {
    const m = /^ {4}if \((.*)\) (\{|return .*;)$/.exec(line);
    if (!m || !/s\.phase === /.test(m[1])) return;
    const text = m[2] === "{" ? done.slice(i + 1, done.indexOf("    }", i)).join("\n") : m[2];
    units.push({ phases: [...m[1].matchAll(/s\.phase === "([a-z-]+)"/g)].map((x) => x[1]), cond: [m[1]], text });
    last = m[2] === "{" ? done.indexOf("    }", i) : i;
  });
  // The lines after the last check are the step that no check names: repair-gate.
  units.push({ phases: PHASES.filter((p) => !units.some((u) => u.phases.includes(p))), cond: [], text: done.slice(last + 1).join("\n") });
  for (const unit of units) {
    for (const line of unit.text.split(/\n(?=\s*(?:if|return|const|\w))/)) {
      const own = /^\s*if \((.*?)\) (?:return|\{)/.exec(line)?.[1], label = [words(unit.cond), own && words([own])].filter(Boolean).join(", ") || null;
      const to = /\bto\(([^{]*)/.exec(line), retry = /\bretry\(([\s\S]*)\);/.exec(line);
      for (const from of unit.phases) {
        if (to) for (const [, phase] of to[1].matchAll(/"([a-z-]+)"/g)) if (PHASES.includes(phase)) add(from, phase, label);
        if (/\btoReview\(/.test(line)) add(from, "review", label);
        if (/\bcheckCode\(\)/.test(line)) add(from, "check", label);
        if (/\bcommit\(/.test(line)) add(from, "commit", /result: "([a-z]+)"/.exec(unit.text)?.[1] ?? null);
        const r = retry && /, "([a-z-]+)"(?:, ("[a-z_]+"|[^,]*))?$/.exec(retry[1]);
        if (r && PHASES.includes(r[1])) add(from, r[1], [label, `repair${/^"/.test(r[2] ?? "") ? ` (${r[2].slice(1, -1)})` : ""}`].filter(Boolean).join(", "), true);
      }
    }
  }
  // The first step of an item, and the repair of a full test run that fails on a clean tree.
  for (const [, a, b] of body(lines, "  function next(want) {", "  }").join("\n").matchAll(/(?:phase: |s\.phase = )[^,;"]*"([a-z-]+)"(?: : "([a-z-]+)")?/g)) {
    for (const phase of [a, b].filter(Boolean)) add(phase === "repair-gate" ? "smoke" : "next", phase, phase === "repair-gate" ? "fail" : null, phase === "repair-gate");
  }
  // One arrow for each transition: a repair with a cause replaces the same repair with no cause.
  const same = (a, b) => a.from === b.from && a.to === b.to && a.repair === b.repair;
  return edges.filter((e, i) => !edges.some((o, j) => same(o, e) && (o.label === e.label ? j < i : e.repair && o.label.startsWith(e.label))));
}

/** The Mermaid diagram of the harness, between the two marks. */
export function flowBlock() {
  const config = JSON.parse(readFileSync(join(HERE, "config.json"), "utf8"));
  const edges = transitions(readFileSync(join(HERE, "run.mjs"), "utf8"));
  const arrow = (e) => `  ${id(e.from)} ${e.repair ? "-.->" : "-->"}${e.label ? `|"${e.label}"|` : ""} ${id(e.to)}`;
  const inside = (e) => e.from !== "smoke" && e.from !== "next" && e.to !== "commit" && e.from !== "repair-gate";
  return [FLOW_START, "```mermaid", "flowchart TD",
    '  build(["build-plan"]) --> smoke{"Full test run on a clean tree"}',
    '  smoke -->|"pass"| next(["start-next-item: the next item"])',
    '  subgraph item["The steps of an item"]',
    ...PHASES.filter((p) => p !== "repair-gate").map((p) => `    ${id(p)}["${p} (${WORKER[p]} agent)"]`),
    `    check{{"Guard, test run${config.mutants?.when === "idle" ? "" : ", mutation tests"}"}}`,
    ...edges.filter(inside).map((e) => `  ${arrow(e)}`),
    "  end",
    `  repair_gate["repair-gate (${WORKER["repair-gate"]} agent)"]`,
    ...edges.filter((e) => !inside(e)).map(arrow),
    `  commit[["Commit${config.push ? ` and push to ${config.push.remote}/${config.push.branch}` : ""}"]] --> next`,
    `  item -.->|"needs owner, or not done after ${config.attempts} tries"| blocked[/"Blocked: a question in harness/out/QUESTIONS.md, the work in git stash"/]`,
    '  blocked -->|"build-plan --panes"| wake(["Wake the orchestrator: harness/out/wake.json, exit code 4"])',
    '  blocked -->|"headless"| next',
    "```", FLOW_END].join("\n");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const text = readFileSync(README, "utf8"), from = text.indexOf(FLOW_START), to = text.indexOf(FLOW_END);
  if (from < 0 || to < from) throw new Error(`harness/README.md has no marks ${FLOW_START} and ${FLOW_END}.`);
  writeFileSync(README, `${text.slice(0, from)}${flowBlock()}${text.slice(to + FLOW_END.length)}`);
  console.log("harness/README.md has the diagram of the harness.");
}
