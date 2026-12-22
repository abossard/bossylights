#!/usr/bin/env node
// The agent harness. It builds the items of the plan (plan/, see plan.mjs) one after the other.
// The script owns each transition: it selects the item and its phase, checks the work of each agent,
// runs the gate itself, moves the item folder to done, makes the commit and pushes. An agent cannot mark an item done.
//
// Two ways to build the plan. The checks are the same.
//   By hand, one step at a time: the same commands that build-plan runs, each in its own process.
//     node harness/run.mjs start-next-item [--item W5]   the next step as JSON, or the reason to stop
//     node harness/run.mjs do-step [--panes]             the worker of the active step, in a TUIOS pane or headless
//     node harness/run.mjs check-answer                  check the step, then the next step or the result
//   Headless: the script starts one `claude -p` call for each step.
//     node harness/run.mjs roads [--once] [--panes tuios] [--item ID | --retry ID]   opt-in, one scheduler on main
//     node harness/run.mjs roads --resume-fixtures ID STASHOID --panes tuios --once   blocked audio fixtures only
//     node harness/run.mjs roads --resume-replays FRAME-PROGRESS STASHOID --panes tuios --once   saved frame tests only
//     node harness/run.mjs build-plan [--once] [--item W5]
//   Panes: workers in TUIOS panes do the steps. A receipt that needs a decision goes to harness/out/wake.json, with exit code 4.
//     node harness/run.mjs build-plan --panes tuios [--once] [--item W5]
//     node harness/run.mjs wait [--after CURSOR] [--timeout MS]   latest progress, run end, mail, chat hint or timeout
//     node harness/run.mjs gate --full                  run the full suite, even for a verified tree
//     node harness/run.mjs road-checks [--status | --once | --retry COMMIT | --full]   verification of merged roads
// More commands: status, plan-index (print the index of plan/), report (a short status for the owner in harness/out/REPORT.txt), scout-eval (the scout of each model and the work after it, from run.log), gate, retry-from-zero <id>, stash-active-step, do-external-items (do the items that a different session had),
//   change-locked-tests <id> (the owner allows a change in a locked test: the blocked work comes back, and the test agent changes the tests).
//   repair-code <id> (the blocked work comes back, and a new write-code step repairs it with the reason of the block).

import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { accessSync, constants, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, unwatchFile, watchFile, writeFileSync } from "node:fs";
import { homedir, loadavg } from "node:os";
import { basename, delimiter, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import * as plan from "./plan.mjs";
import * as mutation from "./mutation.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const FREEHAND = process.env.HARNESS_FREEHAND_MODEL;
const LEAD = process.env.HARNESS_ORCHESTRATOR || process.env.TUIOS_PANE_ID;

// ---------- data: the plan

// The name of an item is a mnemonic in capitals, for example OUT-DDP. A slice is indented below its parent item.
const NAME = "[A-Z][A-Z0-9]*(?:-[A-Z0-9]+)*";
export const isName = (text) => new RegExp(`^${NAME}$`).test(text);

/** True when a test file covers the item: one of its tests has the tag @<name>. */
export const covers = (text, id) => new RegExp(`["'\`]@${id}(?![A-Z0-9-])`).test(text);

const baseOf = (it) => it.parent ?? it.id;

/** True when the item improves the design and keeps the behavior. Its write-tests step only adds tests and tags, and its write-code step changes no test. */
export const isRework = (it) => /\(re-implementation\)/.test(it?.text ?? "");
/** True when the item changes tests and not the product. Its steps are scout, write-tests and review. */
export const isTestItem = (it) => /\(test item\)/.test(it?.text ?? "");
/** The proof command of an item, from a line "Proof: `<command>`" of its text, or null. An item with a proof needs no workflow test with its tag:
 * its test agent writes the test (for example a module test in crates/*\/tests/), the test must make the proof fail first, and the gate runs the proof. */
export const proofOf = (it) => /\bProof: `([^`]+)`/.exec(it?.text ?? "")?.[1] ?? null;
// The files that a test item can change: the tests, their locks, the decisions and the glossary.
const TEST_ITEM_FILES = /^(e2e\/|crates\/[^/]+\/(tests|oracle)\/|harness\/locks\.json$|DECISIONS\.md$|decisions\/[^/]+\.md$|GLOSSARY\.md$)/;
// The test tooling: the Playwright configuration and the scripts of the test runs.
const TOOLING = /^(playwright\.config\.\w+|scripts\/[^/]+)$/;
/** The files of the test tooling that the text of an item names in backticks, for example `scripts/e2e-run.mjs` or `playwright.config.ts:12`. A test item can also change these files. */
export const toolingOf = (it) => [...(it?.text ?? "").matchAll(/`([^`\s]+?)(?::\d[\d-]*)?`/g)].map((m) => m[1]).filter((f) => TOOLING.test(f));
// The files that a re-implementation must not change: the tests, their locks and the Playwright configuration.
const KEPT = /^(e2e\/|crates\/[^/]+\/(tests|oracle)\/|harness\/locks\.json$|playwright\.config\.)/;

// The non-functional checks that a test must not make (TEST-FUNCTIONAL). The prompts of the write-tests and review steps get this list.
const NON_FUNCTIONAL = ["A test checks only the functional change. It must not check a non-functional requirement:",
  "- a wall-clock time or a time limit", "- a sleep", "- a poll with a deadline", "- an absolute count of frames or ticks that depends on threads",
  "- a performance budget or a rate", "- a fixed number that no requirement gives",
  "Use the virtual clock (the fixture `clock`) and deltas: advance the clock, then compare the value with the value before."].join("\n");
// One checkout (ONE-CHECKOUT): each prompt of a worker and of the scout gets this rule.
const road = process.env.HARNESS_ROAD ? JSON.parse(process.env.HARNESS_ROAD) : null;
const ONE_CHECKOUT = [
  "- Do not commit, push, stash or reset. Do not switch branches or access another checkout.",
  "- Do not edit `plan/`, `.claude/` or the harness. Use `harness/out/` for the answer and any other files your role permits there.",
  "- Make no worktree, no branch, no copy of the repository, no copy of a file to read, and no target folder (`CARGO_TARGET_DIR`) or session folder of your own.",
  "- For scratch and build output, if your role permits it, write only in `harness/out/` and in the shared `target/`."].join("\n");
const TESTS = /^(e2e\/|crates\/[^/]+\/(tests|oracle)\/)/;
const COMMENT = /^\s*(\/\/|\/\*|\*)/;
// `.elapsed()` is the Rust call on an Instant. The word alone is also a name of the OS2L protocol: `get_time elapsed absolute`.
const CLOCK = /\b(setTimeout|waitForTimeout|Date\.now|performance\.now|sleep|Instant::now|recv_timeout)\b|\.elapsed\(\)|tokio::time::timeout|\bnew Date\(|\{[^}]*\btimeout\s*:\s*\d/;
// A count of frames or ticks compared with a number literal, for example `frames().length).toBe(10)` or `assert_eq!(frames.len(), 10)`. A delta such as `last + 2` is not a literal.
// Rust uses #[expect(...)] and #![expect(...)] for lints. A change to a lint reason keeps the test assertions.
const CHECK = /(?<!#!?\[\s*)\bexpect(\.\w+)?\s*\(|\bassert(_eq|_ne)?!\s*\(|\bassert\.\w+\(/;
// The files of a push that need no full suite (DOCS-PUSH): the plan, its history, the decisions, the glossary, the README and the harness.
const DOCS = /^(AGENTS\.md$|plan\/|PLAN-HISTORY\.md|DECISIONS\.md|decisions\/|GLOSSARY\.md|README\.md$|harness\/)/;
const FRAME_COUNT = /\b(frames|ticks)(\(\))?(?:(\.len\(\)|\.length)\)*\s*,|(\.len\(\)|\.length)?\)*\s*(\.to\w+\(|[=!<>]=+|[<>]))\s*[1-9]\d*\b(?!\s*[-+*/.])/i;

// A test in e2e/ that makes a target folder of its own, or runs cargo: a quoted "cargo" or a `cargo` command.
const OWN_BUILD = /CARGO_TARGET_DIR|["'`]cargo(["'`]|\s+\w)/;

/** The checks of a test text, each with no whitespace beside a sign: each `expect` call with its matchers, and each check of a Rust test. */
export function checks(text) {
  const code = text.split("\n").filter((line) => !COMMENT.test(line)).join("\n");
  return [...code.matchAll(new RegExp(CHECK.source, "g"))].map((m) => {
    let depth = 0, i = m.index;
    for (; i < code.length; i += 1) {
      if ("([{".includes(code[i])) depth += 1;
      else if (")]}".includes(code[i]) && (depth -= 1) === 0 && !/^\s*\./.test(code.slice(i + 1, i + 80))) break;
    }
    return code.slice(m.index, i + 1).replace(/\s+/g, " ").replace(/ (?=\W)|(?<=\W) /g, "");
  });
}

/** The checks of `before` that `after` does not have: a removed check, or the old form of a changed check. */
const lostChecks = (before, after) => { const left = [...after]; return before.filter((c) => { const i = left.indexOf(c); if (i >= 0) left.splice(i, 1); return i < 0; }); };

/** True when the item text allows a change of the test file: "the tests may change", "may change tests", or "may change" with the name of the file. */
const allowsChange = (text, file) => /\btests may change\b|\bmay change (the |its |locked )?([\w-]+ )?tests\b/.test(text) || (/\bmay change\b/.test(text) && text.includes(basename(file)));

/** The added lines in e2e/ that make a target folder of their own or run cargo. */
export const ownBuild = (lines) => lines.filter(({ file, text }) => file.startsWith("e2e/") && !COMMENT.test(text) && OWN_BUILD.test(text));

/** The added lines of tests that make a non-functional check: a wall-clock time, a sleep, or an absolute count of frames or ticks. */
export const nonFunctional = (lines) => lines.filter(({ file, text }) => TESTS.test(file) && !COMMENT.test(text) && (CLOCK.test(text) || FRAME_COUNT.test(text)));

/** The next item to build, or the reason why the run stops. A blocked item does not stop the run: the next open item follows,
 * except a slice of the same parent, an item that `before` orders after it, or an item whose text names it. 2 blocked items stop the run. */
export function nextItem(items, config, blocked = [], skip = () => false) {
  const open = items.filter((it) => !it.done && !items.some((x) => x.parent === it.id));
  if (blocked.length >= 2) return { stop: `blocked: ${blocked.join(", ")}` };
  const bases = blocked.map((id) => { const b = items.find((x) => x.id === id); return b ? baseOf(b) : id; });
  const names = (text, id) => new RegExp(`(?<![A-Z0-9-])${id}(?![A-Z0-9-])`).test(text);
  const waits = (it) => bases.includes(baseOf(it)) || [...blocked, ...bases].some((id) => config.before[id] === baseOf(it) || names(it.text, id));
  const openOf = (id) => open.find((it) => baseOf(it) === id);
  for (const id of config.first) {
    const it = openOf(id);
    if (it) return waits(it) || skip(it) ? { stop: `blocked: ${blocked.join(", ")}` } : { item: it };
  }
  for (const it of open) {
    if (!config.sequence.includes(it.section) || config.first.includes(baseOf(it))) continue;
    const earlier = Object.keys(config.before).find((id) => config.before[id] === baseOf(it) && openOf(id));
    const candidate = earlier ? openOf(earlier) : it;
    if (!waits(candidate) && !waits(it)) {
      if (config.owner.includes(baseOf(candidate))) return { stop: `owner: ${candidate.id}` };
      if (!skip(candidate)) return { item: candidate };
    }
    if (config.owner.includes(baseOf(it))) return { stop: `owner: ${it.id}` };
  }
  return { stop: blocked.length ? `blocked: ${blocked.join(", ")}` : "complete" };
}

// ---------- data: the usage of the models

// The fixed prologue of a step: the leading calls that only read the prompt, the plan, the decisions, the glossary, the notes or the history.
const FIXED = /(PLAN|DECISIONS|GLOSSARY|AGENTS|NOTES|scout|review|-prompt)\.md|decisions\/|git log/;
const isRead = (tool) => FIXED.test(tool.input?.file_path ?? tool.input?.path ?? tool.input?.command ?? "");

/** One record for each model call of a Claude Code transcript. The entries of one message have the same id. */
function claudeCalls(entries, agent) {
  const calls = new Map();
  for (const e of entries) {
    const m = e.message;
    if (e.type !== "assistant" || !m?.usage) continue;
    const c = calls.get(m.id) ?? { id: m.id, model: m.model, agent, input: m.usage.input_tokens ?? 0, output: m.usage.output_tokens ?? 0,
      cacheRead: m.usage.cache_read_input_tokens ?? 0, cacheWrite: m.usage.cache_creation_input_tokens ?? 0, tools: [] };
    if (Array.isArray(m.content)) c.tools.push(...m.content.filter((b) => b.type === "tool_use"));
    calls.set(m.id, c);
  }
  return [...calls.values()];
}

/** One record for each model call of a GitHub Copilot session (the scout) since a time. It has no tool list.
 * A call of another model than the model of the session is a call of an agent (SCOUT-LEAN). The model of the session is the model of its start,
 * or of its last model change that no agent made. */
function copilotCalls(all, since) {
  const records = all.filter((e) => e.type === "session.usage_record" && (e.timestamp ?? "") >= since);
  const own = all.filter((e) => e.type === "session.start" || (e.type === "session.model_change" && e.data?.source !== "agent"))
    .map((e) => e.data?.selectedModel ?? e.data?.newModel).filter(Boolean).at(-1) ?? records[0]?.data.usage.model;
  return records.map((e) => {
    const u = e.data.usage, n = (type) => u.copilotUsage?.tokenDetails?.find((d) => d.tokenType === type)?.tokenCount ?? 0;
    return { id: e.id, model: u.model, agent: u.model !== own, input: n("input"), output: n("output"), cacheRead: n("cache_read"), cacheWrite: n("cache_write"), tools: null };
  });
}

/** A retry can resume a session or start a new one. Count each request of this step once, including failed runs. */
function freehandCalls(dirs, since) {
  const start = Date.parse(since);
  return dirs.flatMap((dir) => {
    const journal = join(dir, "log/journal.jsonl");
    if (!existsSync(journal)) return [];
    return entries(journal, "").filter((e) => e.kind === "model_call" && Math.round(e.ts * 1000) >= start).map((e) => ({
      id: `${dir}:${e.request ?? e.turn}`, model: e.model ?? e.request_model, agent: false, tools: null,
      input: Math.max(0, e.input_tokens - (e.cached_tokens ?? 0) - (e.cache_write_tokens ?? 0)), output: e.output_tokens,
      cacheRead: e.cached_tokens ?? 0, cacheWrite: e.cache_write_tokens ?? 0,
    }));
  });
}

/** The sum of the calls. W = input + 5 x output + 0.05 x cache read + 1.25 x cache write (the ratios of the list prices). */
export function tally(calls) {
  const unique = [...new Map(calls.map((c) => [c.id, c])).values()];
  const sum = (key) => unique.reduce((n, c) => n + c[key], 0);
  const main = unique.filter((c) => !c.agent);
  const lead = main.findIndex((c) => !(c.tools?.length && c.tools.every(isRead)));
  const t = { models: [...new Set(unique.map((c) => c.model))].sort(), calls: main.length, agentCalls: unique.length - main.length,
    input: sum("input"), output: sum("output"), cacheRead: sum("cacheRead"), cacheWrite: sum("cacheWrite"),
    ctxMax: Math.max(0, ...unique.map((c) => c.input + c.cacheRead + c.cacheWrite)), prologue: lead === -1 ? main.length : lead };
  return { ...t, W: Math.round(t.input + 5 * t.output + 0.05 * t.cacheRead + 1.25 * t.cacheWrite) };
}

const entries = (file, since) => readFileSync(file, "utf8").split("\n").flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } }).filter((e) => (e.timestamp ?? "") >= since);
const recent = (files, since) => files.filter((f) => existsSync(f) && statSync(f).mtime.toISOString() >= since);
const jsonlIn = (dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".jsonl")).map((f) => join(dir, f)) : []);
/** The Claude Code sessions that changed since a time, each with the entries of its subagents. */
const claudeSessions = (dir, since) => recent(jsonlIn(dir), since).map((f) => ({ own: entries(f, since), agents: jsonlIn(join(f.slice(0, -".jsonl".length), "subagents")).flatMap((a) => entries(a, since)) }));
const gotPrompt = (es, prompt) => es.some((e) => e.type === "user" && typeof e.message?.content === "string" && e.message.content.includes(prompt));
const runsHarness = (es) => es.some((e) => e.type === "assistant" && Array.isArray(e.message?.content) && e.message.content.some((b) => b.type === "tool_use" && /harness\/run\.mjs (start-next-item|check-answer|change-locked-tests|repair-code|build-plan)\b|cycle\.sh/.test(b.input?.command ?? "")));

/** The usage of the sessions that got the prompt of a step, since the step started: Claude Code sessions with their subagents,
 * and GitHub Copilot sessions (the scout). A session counts when a prompt that it got names the prompt file. */
export function usage(dirs, prompt, since, freehand = []) {
  const claude = claudeSessions(dirs.claude, since).filter((s) => gotPrompt(s.own, prompt)).flatMap((s) => [...claudeCalls(s.own, false), ...claudeCalls(s.agents, true)]);
  const copilotDirs = existsSync(dirs.copilot) ? readdirSync(dirs.copilot).map((d) => join(dirs.copilot, d, "events.jsonl")) : [];
  const copilot = recent(copilotDirs, since).map((f) => entries(f, ""))
    .filter((es) => es.some((e) => e.type === "user.message" && (e.timestamp ?? "") >= since && (e.data?.content ?? "").includes(prompt))).flatMap((es) => copilotCalls(es, since));
  return tally([...freehand, ...claude, ...copilot]);
}

/** The reason of a stop with no answer, from the newest transcript that got the prompt (IDLE-NUDGE): the time and the type of its last event,
 * and the tool calls of its last message that did not run. A Claude Code tool ran when a tool_result names it; a Copilot tool ran when it has a tool.execution_start. */
export function stopReason(dirs, prompt, since) {
  const claude = claudeSessions(dirs.claude, since).map((s) => s.own).filter((es) => gotPrompt(es, prompt)).map((es) => {
    const blocks = (type, kind) => es.filter((e) => e.type === type && Array.isArray(e.message?.content)).flatMap((e) => e.message.content.filter((b) => b.type === kind).map((b) => ({ ...b, message: e.message.id })));
    const ran = new Set(blocks("user", "tool_result").map((b) => b.tool_use_id)), calls = blocks("assistant", "tool_use");
    const last = es.findLast((e) => e.type === "assistant")?.message?.id;
    return { events: es, open: calls.filter((b) => b.message === last && !ran.has(b.id)).map((b) => b.name) };
  });
  const copilotDirs = existsSync(dirs.copilot) ? readdirSync(dirs.copilot).map((d) => join(dirs.copilot, d, "events.jsonl")) : [];
  const copilot = recent(copilotDirs, since).map((f) => entries(f, ""))
    .filter((es) => es.some((e) => e.type === "user.message" && (e.timestamp ?? "") >= since && (e.data?.content ?? "").includes(prompt))).map((es) => {
      const ran = new Set(es.filter((e) => e.type === "tool.execution_start").map((e) => e.data?.toolCallId));
      const last = es.findLast((e) => e.type === "assistant.message");
      return { events: es, open: (last?.data?.toolRequests ?? []).filter((t) => !ran.has(t.toolCallId)).map((t) => t.name) };
    });
  const t = [...claude, ...copilot].filter((s) => s.events.length).sort((a, b) => (a.events.at(-1).timestamp ?? "").localeCompare(b.events.at(-1).timestamp ?? "")).at(-1);
  if (!t) return "no transcript";
  const e = t.events.at(-1);
  return `last event ${e.timestamp} ${e.type}, tool calls that did not run: ${t.open.join(", ") || "none"}`;
}

/** The usage of the orchestrator since a time: the Claude Code sessions that run the harness and did not get the prompt of the step. */
export function orchestratorUsage(dir, prompt, since) {
  return tally(claudeSessions(dir, since).filter((s) => !gotPrompt(s.own, prompt) && runsHarness(s.own)).flatMap((s) => claudeCalls(s.own, false)));
}

/** The line of the commit body with the usage of one item. */
const k = (n) => `${Math.round(n / 1000)}k`;
const mega = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : k(n));
/** The line that names the tests of other items that failed once and then passed two runs. */
/** The decisions and assumptions of the build agent that are not in the item text, DECISIONS.md or decisions/, one line for each. */
const decisionLines = (list) => (list?.length ? list.map((d) => `- ${d.decision} Options: ${(d.options ?? []).join("; ") || "none"}. Why: ${d.why}`).join("\n") : "none");
const flakyLine = (list) => (list?.length ? `Flaky: ${list.join("; ")}. These tests of other items failed in the test run and passed two more runs.` : null);
/** The scout of each model, from the lines of run.log: an item counts for the model of its first scout step. For each model: the scout tries, minutes and W for each item,
 * the items where the scout answered needs_owner, and after the scout the more tries of write-tests and write-code, the blocks, repair-code and the locked-test changes.
 * Then each item of the model of the newest scout step. */
export function scoutEval(log) {
  const items = new Map();
  let newest = null;
  for (const line of log.split("\n")) {
    const m = /^(?:\d{4}-\d\d-\d\d )?\d\d:\d\d:\d\d(?:[+-]\d\d:\d\d)? (\S+) (.*)$/.exec(line);
    if (!m) continue;
    const [, id, rest] = m;
    if (!items.has(id)) items.set(id, { id, model: null, result: "open", phase: null, tries: 0, minutes: null, W: 0, owner: 0, later: 0, blocks: 0, repair: 0, locked: 0 });
    const it = items.get(id);
    const use = /^scout \d+ usage: ([^,]+), .*\bW ([\d.]+)([kM])\b(?:.*\bminutes (\d+))?/.exec(rest), step = /^([a-z-]+) (\d+): (\w+)$/.exec(rest);
    if (use) {
      it.model ??= use[1];
      newest = use[1];
      it.W += Number(use[2]) * (use[3] === "M" ? 1e6 : 1e3);
      if (use[4]) it.minutes = (it.minutes ?? 0) + Number(use[4]);
    } else if (step) {
      it.phase = step[1];
      if (step[1] === "scout") { it.tries += 1; if (step[3] === "needs_owner") it.owner += 1; }
      else if (["write-tests", "write-code"].includes(step[1]) && Number(step[2]) > 1) it.later += 1;
    } else if (rest.startsWith("BLOCKED: ")) {
      it.result = "blocked";
      if (it.phase && it.phase !== "scout") it.blocks += 1;
    } else if (rest === "REPAIR-CODE" || rest === "CHANGE-LOCKED-TESTS") {
      it.result = "open";
      it[rest === "REPAIR-CODE" ? "repair" : "locked"] += 1;
    } else if (rest.startsWith("committed: ")) it.result = "done";
    else if (rest.startsWith("START: ")) it.result = "open";
  }
  const rows = [...items.values()].filter((it) => it.model);
  const sum = (list, key) => list.reduce((n, it) => n + (it[key] ?? 0), 0);
  const after = (list) => `After the scout: more tries ${sum(list, "later")}, blocks ${sum(list, "blocks")}, repair-code ${sum(list, "repair")}, locked-test changes ${sum(list, "locked")}.`;
  const models = [...new Set(rows.map((it) => it.model))].map((model) => {
    const list = rows.filter((it) => it.model === model), timed = list.filter((it) => it.minutes !== null), n = (result) => list.filter((it) => it.result === result).length;
    return `${model}: items ${list.length} (done ${n("done")}, blocked ${n("blocked")}, open ${n("open")}). Scout for each item: tries ${(sum(list, "tries") / list.length).toFixed(1)}, ` +
      `minutes ${timed.length ? (sum(timed, "minutes") / timed.length).toFixed(1) : "none"} (items with a time: ${timed.length}), W ${mega(sum(list, "W") / list.length)}. Items with a scout needs_owner: ${list.filter((it) => it.owner).length}. ${after(list)}`;
  });
  const own = rows.filter((it) => it.model === newest);
  return [...models, ...(newest ? [`Items of ${newest}:`, ...own.map((it) => `- ${it.id}: ${it.result}. Scout: tries ${it.tries}, minutes ${it.minutes ?? "none"}, W ${mega(it.W)}, needs_owner ${it.owner}. ${after([it])}`)] : [])].join("\n");
}

export const tokensLine = (t) => `Tokens: W ${mega(t.workers + t.scout + t.orchestrator)} (workers ${mega(t.workers)}, scout ${mega(t.scout)}, orchestrator ${mega(t.orchestrator)}), calls ${t.calls}, bypasses ${t.bypasses}`;

// ---------- data: the fixed context of a prompt

/** The clauses of the brackets of a text: "(Q1, M2; owner, 2026-12-12)" gives "Q1, M2" and " owner, 2026-12-12". */
const clauses = (text) => [...text.matchAll(/\(([^()]*)\)/g)].flatMap((m) => m[1].split(";"));
/** The marks of the clauses, for example "Q59", "M 20" or "A 50", as "Q59", "M20" and "A50". */
const marks = (list) => new Set(list.flatMap((c) => [...c.matchAll(/(?<![A-Za-z0-9])([QMA]) ?(\d+)(?!\d)/g)].map((x) => x[1] + x[2])));

/** The newest entry of the handover log: the last "###" entry of the section "Handover log". */

/** The context that the script writes into each prompt, so that the agent does not read it again. */
export function fixedContext({ phase, text, handover, decisions, log, glossary, scout }) {
  // An item names a decision at the start of a clause: "(Q40, M27)", "(owner, 2026-12-11; Q43)". "(drafts Q1 to Q3 of `FSM.md`)" and "(D3-A4)" name marks of other files.
  const want = marks(clauses(text).filter((c) => /^\s*[QMA] ?\d/.test(c)));
  const lines = decisions.split("\n").filter((line) => [...marks(clauses(line))].some((x) => want.has(x)));
  return [
    "## Context", "", "The context below is current. Read more only when you need it.", "",
    "### The decisions that the item names", "", lines.join("\n") || "none", "",
    "### The newest entry of the handover log", "", handover, "",
    "### `git log --oneline -8`", "", log.trim(), "",
    ...(["write-tests", "change-locked-tests", "write-code", "repair-gate", "review"].includes(phase) && glossary ? ["### `GLOSSARY.md`", "", glossary.trim(), ""] : []),
    ...(["size-item", "write-tests", "write-code"].includes(phase) && scout ? ["### The report of the scout", "", scout.trim(), ""] : []),
  ].join("\n");
}

// ---------- actions

function sh(command, { cwd, env } = {}) {
  const r = spawnSync(command, { cwd, shell: true, encoding: "utf8", env: { ...process.env, ...env }, maxBuffer: 256 * 1024 * 1024 });
  return { ok: r.status === 0, stdout: r.stdout, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
}

// Display only. A worker or the pane that called this command is not necessarily the lead.
const tuiosCommand = (process.env.HARNESS_TUIOS ?? "tuios").split(" ");
function leadCommand(session, args, timeout, sync = false) {
  const lead = process.env.HARNESS_ORCHESTRATOR, [bin, ...prefix] = tuiosCommand;
  if (!/^[\w-]+$/.test(lead ?? "")) return;
  try {
    const command = [...prefix, ...args, "-s", session, "-w", lead], options = { stdio: "ignore", timeout, killSignal: "SIGKILL" };
    if (sync) { spawnSync(bin, command, options); return; }
    const child = spawn(bin, command, options);
    child.on("error", () => {});
    return child;
  } catch {}
}

function publish({ run, out, session }, event, summary) {
  try {
    const line = JSON.stringify({ run, at: stamp(), ...event });
    writeFileSync(join(out, "events.jsonl"), `${line}\n`, { flag: event.type === "start" ? "w" : "a" });
  } catch {} // A display failure cannot stop the run.
  // The synchronous runner sends its summaries in order. Never wait for TUIOS in the watch process.
  const text = summary.replace(/\s+/g, " ").slice(0, 80);
  leadCommand(session, ["set-agent-meta", "--source", "bossylights", "--ttl", "10m", `summary=${text}`], 500, event.type !== "mutant")?.unref();
}

// Only the watch process can see intermediate reports during spawnSync. These counts never arm a timer or settle a test.
export function observeMutants(path, started, batch) {
  const { item, crate, selected, nextest } = batch, pending = new Set(selected), total = pending.size;
  let missed = 0, timeouts = 0;
  const sample = () => {
    try {
      const report = JSON.parse(readFileSync(path, "utf8")), start = Date.parse(report.start_time);
      if (!(start >= started && start <= Date.now()) || !Array.isArray(report.outcomes)) return;
      for (const o of report.outcomes) {
        const { name, file } = o?.scenario?.Mutant ?? {};
        if (!pending.has(name) || name.split(":", 1)[0] !== file) continue;
        const proof = mutation.classify(dirname(path), o, nextest, started);
        if (proof.issue && nextest) continue; // The retry with Cargo owns the result.
        const status = proof.issue ? "inconclusive" : proof.status === "noUi" ? "missed" : proof.status;
        pending.delete(name);
        if (status === "missed") missed++;
        if (status === "timeout") timeouts++;
        const current = total - pending.size;
        publish(batch, { type: "mutant", item, crate, batch: started, current, total, name, status, missed, timeouts },
          `${item} ${crate} ${current}/${total} · ${missed} missed, ${timeouts} timed out · ${status} ${basename(name.split(": ")[0])}`);
      }
    } catch {} // The report can be absent or only partly written.
  };
  process.once("exit", sample); // Also read a short batch and the last update before exit.
  watchFile(path, { interval: 250, persistent: false }, sample);
}

// One snapshot per call. The cursor identifies the last complete line of this run. Hints never consume mail or read pane text.
function waitForProgress(h, argv) {
  const option = (key) => argv.includes(key) ? argv[argv.indexOf(key) + 1] : undefined;
  const ms = Number(option("--timeout") ?? 30000), after = option("--after") ?? "0";
  if (!Number.isInteger(ms) || ms < 0 || ms > 2147483647) { console.error("Specify a timeout in milliseconds."); return 2; }
  const file = join(h.out, "events.jsonl"), hints = [];
  let done = false;
  const finish = (reason, cursor = after, event = null) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    unwatchFile(file, check);
    for (const child of hints) if (child.exitCode === null) child.kill("SIGKILL");
    console.log(JSON.stringify({ reason, cursor, event }));
  };
  const check = () => {
    try {
      const data = readFileSync(file), end = data.lastIndexOf(10);
      if (end <= 0) return;
      const event = JSON.parse(data.toString("utf8", data.lastIndexOf(10, end - 1) + 1, end));
      const cursor = `${event.run}:${end + 1}`;
      if (cursor !== after) finish(event.type === "end" ? "end" : "progress", cursor, event);
    } catch {} // No complete event yet.
  };
  const timer = setTimeout(() => { check(); finish("timeout"); }, ms);
  watchFile(file, { interval: 250 }, check);
  check();
  const hint = (reason, ...args) => {
    const child = leadCommand(h.config.tuiosSession ?? "bossylights", ["wait-for", ...args, "--timeout", String(ms)], ms);
    if (!child) return;
    hints.push(child);
    child.once("close", (code) => { if (code === 0 && !done) finish(reason); });
  };
  if (!done && ms) {
    hint("mail", "agent-message");
    if (process.env.HARNESS_CHAT_PATTERN) hint("chat", "window-output", "--new", "--pattern", process.env.HARNESS_CHAT_PATTERN);
  }
  return 0;
}

// The runner of a test run. It writes stdout and stderr into one stream in their order. After `silentMs` with no output,
// or after `timeoutMs` in all, it stops the full process tree of the command: the processes of the command, their children and so on,
// also each process that starts a process group of its own. It sends SIGINT to the process group of the command first, so that Playwright
// writes its report. When the command ends, or after 30 s, it sends SIGKILL to each process of the tree.
const WATCH = `
const { execFileSync, spawn } = require("node:child_process");
const { loadavg } = require("node:os");
const [command, silentMs, timeoutMs, reportPath] = process.argv.slice(1);
const started = Date.now();
// The verifier can die while this watchdog still owns a detached process group.
// Only the watchdog can release its checkout after the command closes.
const lease = process.env.HARNESS_VERIFY_OWNER && "harness/out/check-command.lock";
if (lease) {
  const owner = Number(process.env.HARNESS_VERIFY_OWNER);
  delete process.env.HARNESS_VERIFY_OWNER;
  require("node:fs").writeFileSync(lease, String(process.pid), { flag: "wx" });
  if (process.ppid !== owner) { require("node:fs").unlinkSync(lease); process.exit(1); }
  process.stdout.on("error", (e) => { if (e.code !== "EPIPE") throw e; });
}
const child = spawn(command, { shell: true, detached: true, stdio: ["ignore", "pipe", "pipe"] });
const tree = () => {
  const rows = execFileSync("ps", ["-A", "-o", "pid=,ppid="], { encoding: "utf8" }).trim().split("\\n").map((l) => l.trim().split(/\\s+/).map(Number));
  const pids = [child.pid];
  for (const pid of pids) pids.push(...rows.filter((r) => r[1] === pid).map((r) => r[0]));
  return pids;
};
let stopped = 0, timer, pids = [];
const end = () => { for (const pid of pids) try { process.kill(pid, "SIGKILL"); } catch {} try { process.kill(-child.pid, "SIGKILL"); } catch {} };
const stop = (code) => {
  if (stopped) return;
  stopped = code;
  pids = tree();
  try { process.kill(-child.pid, "SIGINT"); } catch {}
  setTimeout(() => { end(); setTimeout(() => { flush(); process.exit(code); }, 1000); }, 30000).unref();
};
const arm = () => { clearTimeout(timer); timer = setTimeout(() => stop(124), Number(silentMs)); };
// A batch may take hours. Only a new outcome of this run extends its guard. Test output does not.
let completed = 0;
const expired = () => {
  if (reportPath) {
    try {
      const { readFileSync, statSync } = require("node:fs");
      const written = statSync(reportPath).mtimeMs;
      const report = JSON.parse(readFileSync(reportPath, "utf8"));
      const left = Math.ceil(written + Number(timeoutMs) - Date.now());
      if (Date.parse(report.start_time) >= started && report.outcomes.length > completed && left > 0) {
        completed = report.outcomes.length;
        timer = setTimeout(expired, Math.min(left, Number(timeoutMs)));
        return;
      }
    } catch {}
  }
  stop(125);
};
setTimeout(expired, Number(timeoutMs)).unref();
if (!reportPath) arm();
// The runner writes whole lines. After the line of a failed test (the list reporter of Playwright: "✘", cargo test: "... FAILED"), it writes the load average of the computer.
const FAILED = /^\\s*✘ |^test \\S+ \\.\\.\\. FAILED$/;
const rest = new Map();
const write = (s, d) => {
  const text = (rest.get(s) ?? "") + d, cut = text.lastIndexOf("\\n") + 1;
  rest.set(s, text.slice(cut));
  for (const line of text.slice(0, cut).split("\\n").slice(0, -1)) process.stdout.write(line + "\\n" + (FAILED.test(line) ? "The load average of the computer (1, 5, 15 min) at this failure: " + loadavg().map((n) => n.toFixed(2)).join(" ") + "\\n" : ""));
};
const flush = () => { for (const text of rest.values()) process.stdout.write(text); rest.clear(); };
for (const s of [child.stdout, child.stderr]) { s.setEncoding("utf8"); s.on("data", (d) => { write(s, d); if (!stopped && !reportPath) arm(); }); }
child.on("close", (code) => {
  clearTimeout(timer); flush(); if (stopped) end();
  if (lease) require("node:fs").unlinkSync(lease);
  process.exit(stopped || (code ?? 1));
});
if (reportPath && process.argv[5]) {
  try { require(process.argv[5]).observeMutants(reportPath, started, JSON.parse(require("node:fs").readFileSync(0, "utf8"))); } catch {}
}
`;

/** Run a test run. `silent` is true when it printed no output for `silentMs`, and `timedOut` when it passed `timeoutMs`. `code` is its exit code. */
function watch(command, { cwd, env, silentMs, timeoutMs, reportPath = "", batch }) {
  const started = Date.now();
  const args = ["-e", WATCH, command, String(silentMs), String(timeoutMs), reportPath];
  if (batch) args.push(fileURLToPath(import.meta.url));
  const r = spawnSync(process.execPath, args, { cwd, input: batch && JSON.stringify(batch), encoding: "utf8", env: { ...process.env, ...env }, maxBuffer: 256 * 1024 * 1024 });
  return { ok: r.status === 0, code: r.status, out: r.stdout ?? "", seconds: Math.round((Date.now() - started) / 1000), silent: r.status === 124, timedOut: r.status === 125 };
}

/** The failed tests in the output of `cargo test`: the name, the crate, the file and the line of the panic, the first lines of the panic,
 * and the arguments that run the target again. */
export function rustFailures(out) {
  return out.split(/^\s*Running (?:unittests )?/m).slice(1).flatMap((part) => {
    const target = /^\S+/.exec(part)[0], rerun = /to rerun pass `([^`]+)`/.exec(part)?.[1] ?? null;
    return [...part.matchAll(/^---- (\S+) stdout ----\n([\s\S]*?)(?=^---- |^failures:)/gm)].map(([, title, body]) => {
      const panic = /panicked at ([^\n]+?):(\d+):\d+:\n([\s\S]*)/.exec(body);
      return { file: panic?.[1] ?? target, line: Number(panic?.[2] ?? 0), title, tags: [], crate: /-p (\S+)/.exec(rerun ?? "")?.[1] ?? null, rerun,
        error: (panic?.[3] ?? body).split("\n").filter((l) => l.trim() && !l.startsWith("note: ")).slice(0, 5).join("\n") };
    });
  });
}

/** The Rust tests that did not end: cargo test names each test that runs for more than 60 seconds, and a result line when it ends. */
const rustUnfinished = (out) => [...out.matchAll(/^test (\S+) has been running for over 60 seconds$/gm)].map((m) => m[1]).filter((name) => !out.split("\n").some((l) => l.startsWith(`test ${name} ... `)));

/** The local date and time with the offset of the zone, for example 2026-12-13 03:08:12+01:00. Each log of the harness writes its time in this format. */
const stamp = (date = new Date()) => {
  const two = (n) => String(Math.abs(n)).padStart(2, "0"), offset = -date.getTimezoneOffset();
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}${offset < 0 ? "-" : "+"}${two(Math.trunc(offset / 60))}:${two(offset % 60)}`;
};
const tail = (text, lines = 60) => text.trimEnd().split("\n").slice(-lines).join("\n");
const sha = (text) => createHash("sha256").update(text).digest("hex");
/** The load average of the computer for 1, 5 and 15 minutes, for example "3.10 4.25 5.00": a value, with no limit (owner, 2026-12-20: the impact of load is transparent). */
const loadAverage = () => loadavg().map((n) => n.toFixed(2)).join(" ");
const LOAD = "The load average of the computer (1, 5, 15 min)";
const SIZES = ["small", "normal", "hard"];
export const WORKER = { scout: "Scout", "size-item": "Check", review: "Check", "write-tests": "Test", "change-locked-tests": "Test", "write-code": "Build", "repair-gate": "Build" };
const MODEL_IDS = { opus: "claude-opus-5-5", sonnet: "claude-sonnet-5-5" };
/** True when a model of harness/config.json runs in the GitHub Copilot CLI; a Claude model runs in Claude Code. */
const inCopilot = (model) => !(model in MODEL_IDS) && !String(model).startsWith("claude-");
const SCHEMA = { scout: "work", "size-item": "size-item", review: "review", "write-tests": "work", "change-locked-tests": "work", "write-code": "write-code", "repair-gate": "work" };
const PARALLEL = ["Work fast. Use parallel agents inside this job.",
  "- Start read-only agents to search the code, each with one question.",
  "- When the item has parts that do not touch the same files, for example the engine and the UI, agree the interface between them first. Then start one agent for each part at the same time.",
  "- You do the integration and you run the tests. Tell each agent to report a failure plainly."].join("\n");

/** Freehand writes the answer with Bash. Check the types and constraints used in harness/schemas/ before check-answer. */
function matches(value, schema) {
  if (schema.enum) return schema.enum.includes(value);
  if (schema.type === "array") return Array.isArray(value) && value.length >= (schema.minItems ?? 0) && value.length <= (schema.maxItems ?? Infinity) && value.every((v) => matches(v, schema.items));
  if (schema.type === "object") return value && typeof value === "object" && !Array.isArray(value) && schema.required.every((k) => Object.hasOwn(value, k)) &&
    Object.keys(value).every((k) => Object.hasOwn(schema.properties, k) && matches(value[k], schema.properties[k]));
  return typeof value === schema.type;
}

/** The script runs a worker's proof outside its sandbox. Check new proofs before they enter the state or the plan. */
function scopedProofs({ proof, slices }) {
  const safe = (cmd) => /^cargo test -p \w[\w-]* --test \w[\w-]*$/.test(cmd);
  if (proof !== undefined && !safe(proof)) return false;
  for (const { text } of slices ?? []) {
    for (const [, cmd] of text.matchAll(/\bProof:\s*(?:`([^`]*)`)?/g)) if (!safe(cmd)) return false;
  }
  return true;
}

function makeHarness(root, job = road) {
  const road = job;
  const config = JSON.parse(readFileSync(join(root, "harness/config.json"), "utf8"));
  if (road) {
    // A road worker still runs the normal checks and review. Only the scheduler can publish its commit.
    if (root !== road.path || !config.roads?.enabled || !existsSync(join(root, ".git")) || statSync(join(root, ".git")).isDirectory())
      throw new Error("A road needs its own assigned checkout.");
    config.push = null;
    config.focusedTest ??= config.itemTest;
    config.daily ??= [0, 12];
  }
  const out = join(root, "harness/out");
  mkdirSync(out, { recursive: true });
  const read = (path) => readFileSync(join(root, path), "utf8");
  const write = (path, text) => writeFileSync(join(root, path), text);
  const has = (path) => existsSync(join(root, path));
  const git = (args) => sh(`git ${args}`, { cwd: root });
  const log = (line) => {
    const text = `${stamp()} ${line}`;
    console.error(text);
    writeFileSync(join(out, "run.log"), `${text}\n`, { flag: "a" });
  };
  const json = (path, fallback) => { try { return JSON.parse(readFileSync(path, "utf8")); } catch { return fallback; } };
  const statePath = join(out, "state.json"), progressPath = join(out, "progress.json");
  const loadState = () => json(statePath, null);
  // The folder of the item shows the step: plan/_process/<phase>/. The move comes first, so that a kill leaves no state without its folder.
  const saveState = (s) => {
    if (plan.items(root).some((it) => it.id === s.item.id)) plan.move(root, s.item.id, `_process/${s.phase}`);
    // A temp file and a rename: a reader (the hook) never sees half a file.
    writeFileSync(`${statePath}.tmp`, JSON.stringify(s, null, 2));
    renameSync(`${statePath}.tmp`, statePath);
  };
  const clearState = () => rmSync(statePath, { force: true });
  const progress = () => json(progressPath, { blocked: [] });
  const saveProgress = (p) => writeFileSync(progressPath, JSON.stringify(p, null, 2));

  const quote = (value) => /^[\w./:-]+$/.test(value) ? value : `'${value.replaceAll("'", "'\\''")}'`;
  const withFiles = (command, files) => command.replace("{files}", () => files.map(quote).join(" "));
  const specs = (prefix) => {
    const dir = join(root, config.testDir);
    return existsSync(dir) ? readdirSync(dir).filter((f) => f.startsWith(prefix) && f.endsWith(".spec.ts")).sort().map((f) => `${config.testDir}/${f}`) : [];
  };
  const testFiles = (id) => specs("").filter((f) => covers(read(f), id));
  const locksPath = "harness/locks.json";
  // The locks cover each file under e2e/ and crates/*/tests/ that git shows.
  // Before the lock, the script formats each changed Rust test with `rustFormat`: the build agent cannot change a locked test, and `cargo fmt --check` reads it.
  const formatTests = () => {
    const files = changedFiles().filter((f) => /^crates\/[^/]+\/(tests|oracle)\/.*\.rs$/.test(f) && has(f));
    if (files.length && config.rustFormat) sh(withFiles(config.rustFormat, files), { cwd: root });
  };
  const lockTests = () => { formatTests(); write(locksPath, `${JSON.stringify(Object.fromEntries(git("ls-files -co --exclude-standard").out.split("\n").filter((f) => TESTS.test(f) && has(f)).sort().map((f) => [f, sha(read(f))])), null, 2)}\n`); };
  const dirty = () => git("status --porcelain").out.trim();
  /** Only the script changes the plan: plan/ goes back to HEAD. An agent change in plan/ does not stay. */
  const restorePlan = () => { git("restore -q -s HEAD -SW -- plan"); git("clean -fdxq -- plan"); };
  /** A step that stopped before it saved its state (kill -9) left its item in plan/_process/: the item goes back to open. */
  const reconcile = () => { if (!loadState()) for (const it of items().filter((x) => x.state.startsWith("_process/"))) plan.move(root, it.id, "open"); };
  // The changes of the step. plan/ is not one of them: the script moves the item folder, and the guard puts the rest of plan/ back.
  const changedFiles = () => road?.changes ?? git("status --porcelain -uall").out.split("\n").map((l) => l.slice(3).replace(/^"|"$/g, "")).filter((f) => f && !f.startsWith("plan/"));
  const tree = () => sha(git("status --porcelain -- . ':(exclude)plan'").out + git("diff HEAD -- . ':(exclude)plan'").out);
  /** The lines that the step adds: each line of a new file, and the added lines of a changed file. */
  const addedLines = () => {
    let file = "";
    const changed = git("diff HEAD -U0 --no-color --no-ext-diff").out.split("\n").flatMap((line) => {
      if (line.startsWith("+++ ")) file = line.slice("+++ b/".length);
      return line.startsWith("+") && !line.startsWith("+++ ") ? [{ file, text: line.slice(1) }] : [];
    });
    const added = git("ls-files --others --exclude-standard").out.split("\n").filter((f) => TESTS.test(f));
    return [...changed, ...added.flatMap((f) => read(f).split("\n").map((text) => ({ file: f, text })))];
  };
  /** The checks that the step changes or removes in a test: the removed lines of a changed or deleted test file that make a check. */
  const removedChecks = () => {
    let file = "";
    return git("diff HEAD -U0 --no-color --no-ext-diff").out.split("\n").flatMap((line) => {
      if (line.startsWith("--- ")) file = line.slice("--- a/".length);
      return line.startsWith("-") && !line.startsWith("--- ") ? [{ file, text: line.slice(1) }] : [];
    }).filter(({ file, text }) => TESTS.test(file) && !COMMENT.test(text) && CHECK.test(text));
  };
  const items = () => plan.items(root);
  const itemOf = (id) => items().find((it) => it.id === id);
  const parentOf = (id) => { const it = itemOf(id); return it ? baseOf(it) : id; };
  /** The proof of an item: the line of its text, or the proof that the test agent of the active step gave. */
  const proofFor = (id) => proofOf(itemOf(id)) ?? (loadState()?.item.id === id ? loadState()?.proof : null) ?? null;
  const needsTest = (id) => config.needsTest.includes(itemOf(id)?.section) || !!proofFor(id);
  const rework = (id) => isRework(itemOf(id));
  const testOnly = (id) => isTestItem(itemOf(id));
  /** One command for each crate with a changed Rust test: its changed test targets, or all its tests when a shared file changed. */
  const rustTests = (files = changedFiles(), includeSource = false) => {
    const targets = new Map();
    for (const f of files) {
      const source = /^(crates\/[^/]+)\/(?:src|oracle)\//.exec(f);
      if (includeSource && source) targets.set(source[1], [null]);
      if (!has(f)) continue;
      const m = /^(crates\/[^/]+)\/tests\/(?:([^/]+)\.rs|([^/]+)\/main\.rs|.+)$/.exec(f);
      if (m) targets.set(m[1], [...(targets.get(m[1]) ?? []), m[2] ?? m[3] ?? null]);
    }
    return [...targets].map(([crate, list]) => config.rustTest.replace(/\{crate\}|\{targets\}/g, (key) =>
      key === "{crate}" ? quote(crate) : list.includes(null) ? "--tests" : [...new Set(list)].map((t) => `--test ${quote(t)}`).join(" ")));
  };
  // A window is a local calendar interval, not a timer. Resume in today's interval only.
  const windowAt = (date = new Date()) => {
    const hours = config.daily;
    if (!hours) return null;
    if (![2, 3].includes(hours.length) || hours[0] !== 0 || !hours.every((h, i) => Number.isInteger(h) && h < 24 && (!i || h > hours[i - 1])))
      throw new Error("Use two or three local hours in order, starting with 0.");
    return `${stamp(date).slice(0, 10)}T${String(hours.findLast((h) => h <= date.getHours())).padStart(2, "0")}`;
  };
  const verification = join(out, "verification.json"), fullPass = join(out, "full-pass.json");
  const headTree = () => git("rev-parse HEAD^{tree}").stdout.trim();
  const gatePassed = () => {
    const proof = json(verification, null);
    return ["focused", "full", "docs"].includes(proof?.scope) && proof.tree && proof.tree === headTree() ? proof.scope : null;
  };
  function markGatePass({ scope, window, at }) {
    const tree = headTree();
    if (!tree || dirty()) throw new Error("The tree changed during verification.");
    const save = (file, value) => {
      writeFileSync(`${file}.tmp`, `${JSON.stringify(value)}\n`);
      renameSync(`${file}.tmp`, file);
    };
    const evidence = road ? { item: road.item, token: road.token, commit: git("rev-parse HEAD").stdout.trim() } : {};
    save(verification, { tree, scope, window, at, ...evidence });
    if (scope === "full") save(fullPass, { tree, window, at });
  }

  // A tag selects its entire workflow file. Changed specs and file readers must run even without the item tag.
  function focus(id, changes) {
    if (!id || !config.daily || rework(id) || !config.focusedTest?.includes("{files}")) return null;
    const tags = new Set([id]);
    for (const it = new Map(items().map((item) => [item.id, item]));;) {
      const parent = it.get([...tags].at(-1))?.parent;
      if (!parent || tags.has(parent)) break;
      tags.add(parent);
    }
    const files = new Set(), inputs = [];
    for (const f of changes) {
      if (!has(f) || f.includes(" -> ")) return null;
      if (f === locksPath) continue;
      if (/^e2e\/(?:workflows\/)?[\w-]+\.spec\.ts$/.test(f)) files.add(f);
      else if (!/^crates\/[\w-]+\/(?:src|tests|oracle)\/[\w./-]+\.rs$/.test(f)
        && !/^ui\/src\/[\w-]+\.tsx?$/.test(f) && !/^(?:decisions\/.*|DECISIONS|GLOSSARY)\.md$/.test(f)) return null;
      if (/^ui\/src\/(?:main|engine|engine-api|connection|port|socket-port|layouts)\./.test(f)) return null;
      inputs.push(f);
    }
    if (!inputs.length) return null;
    const top = readdirSync(join(root, "e2e")).filter((f) => f.endsWith(".spec.ts")).map((f) => `e2e/${f}`);
    for (const file of [...specs(""), ...top]) {
      const text = read(file);
      if ([...tags].some((tag) => covers(text, tag)) || text.split("\n").some((line) => !COMMENT.test(line) && inputs.some((f) => line.includes(f)))) files.add(file);
    }
    // These checks scan directories, not named paths.
    if (inputs.some((f) => f.startsWith("e2e/")) && has("e2e/workflows/test-limits-ui.spec.ts")) files.add("e2e/workflows/test-limits-ui.spec.ts");
    if (inputs.some((f) => f.startsWith("crates/")) && has("e2e/workflows/product-files.spec.ts")) files.add("e2e/workflows/product-files.spec.ts");
    return files.size ? [...files].sort() : null;
  }

  // The size of an item selects the model and the effort of its test agent and its build agent.
  // A later try uses the next size, so a hard problem gets more effort only when it needs it.
  const sizeFile = (id) => join(out, id, "size");
  const sizeOf = (id) => (existsSync(sizeFile(id)) ? readFileSync(sizeFile(id), "utf8").trim() : (config.sizeOf[parentOf(id)] ?? "normal"));
  const setSize = (id, size) => { mkdirSync(join(out, id), { recursive: true }); writeFileSync(sizeFile(id), SIZES.includes(size) ? size : "normal"); };
  const profile = (role, id, attempt) => config.roles[role] ?? config.sizes[SIZES[Math.min(SIZES.indexOf(sizeOf(id)) + attempt - 1, SIZES.length - 1)]];

  /** The decisions: DECISIONS.md and each file in decisions/, so that both the one file and a split work. */
  const decisionsText = () => [...(has("DECISIONS.md") ? [read("DECISIONS.md")] : []),
    ...(has("decisions") ? readdirSync(join(root, "decisions")).filter((f) => f.endsWith(".md")).sort().map((f) => read(`decisions/${f}`)) : [])].join("\n");

  // Use the same assignment in the launch message and the prompt. Enabling roads alone does not assign one.
  function assignment(id, phase) {
    const scope = road && config.roads.items?.[id];
    return [
      `Assignment: ${phase} for ${id}. Work only in \`${root}\` on \`${road?.branch ?? "main"}\`.`,
      scope?.screen && `Screen: ${scope.screen}.`,
      scope?.files?.length && `Declared files: ${scope.files.join(", ")}. Stay within this list and the limits of your role.`,
      road && "Mutation checks are deferred until after merge. Pending or failed checks block release.",
    ].filter(Boolean).join("\n");
  }

  /** The step that an agent must do now: its brief is in a file, and its answer goes into a file. */
  function step(s) {
    const id = s.item.id, dir = join(out, id);
    mkdirSync(dir, { recursive: true });
    const answer = `harness/out/${id}/${s.phase}-answer.json`;
    const schema = read(`harness/schemas/${SCHEMA[s.phase]}.json`).trim();
    const scope = s.phase === "review" && s.verification?.scope;
    const verification = ["focused", "full"].includes(scope) ? `The ${scope} test run passed.` : "No test run is recorded for this review.";
    const vars = { VERIFICATION: verification, ID: id, TEXT: s.item.text, PARALLEL: config.parallelAgents ? PARALLEL : "", FILES: (s.files ?? []).join(", ") || "none", FEEDBACK: s.feedback, DIFF: `harness/out/${id}/diff.patch`, DECISIONS: decisionLines(s.decisions), NON_FUNCTIONAL,
      ONE_CHECKOUT: `${assignment(id, s.phase)}\n${ONE_CHECKOUT}` };
    let prompt = read(`harness/prompts/${s.phase}.md`);
    for (const [key, value] of Object.entries(vars)) prompt = prompt.replaceAll(`{${key}}`, value);
    const scout = join(dir, "scout.md");
    prompt += `\n${fixedContext({ phase: s.phase, text: s.item.text, handover: plan.newestHandover(root), decisions: decisionsText(),
      log: git("log --oneline -8").out, glossary: has("GLOSSARY.md") ? read("GLOSSARY.md") : "", scout: existsSync(scout) ? readFileSync(scout, "utf8") : "" })}`;
    prompt += `\nYour answer\nWrite one JSON object to the file \`${answer}\`. It must match this schema:\n${schema}\n`;
    if (config.ultracode.includes(s.phase)) prompt = `ultracode\n\n${prompt}`;
    writeFileSync(join(dir, `${s.phase}-prompt.md`), prompt);
    const use = profile(s.phase, id, s.attempt);
    return { id, text: s.item.text, phase: s.phase, worker: WORKER[s.phase], model: FREEHAND ?? use.model, effort: use.effort, attempt: s.attempt, fresh: s.phase !== "scout" && s.fresh !== false,
      prompt: `harness/out/${id}/${s.phase}-prompt.md`, answer };
  }

  /** The failed tests of the last test run: the file in the repository, the line, the title, the tags and the first lines of the error. */
  function reportSpecs() {
    const report = config.results ? json(join(root, config.results), null) : null;
    const specsOf = (suite) => [...(suite.specs ?? []), ...(suite.suites ?? []).flatMap(specsOf)];
    const base = report?.config?.rootDir;
    return (report?.suites ?? []).flatMap(specsOf).map((x) => ({ ...x, file: base && x.file ? relative(root, join(base, x.file)) : (x.file ?? ""), results: (x.tests ?? []).flatMap((t) => t.results ?? []) }));
  }
  const failedTests = () => reportSpecs().filter((x) => x.ok === false).map((x) => ({ file: x.file, line: x.line, title: x.title, tags: x.tags ?? [],
    error: (x.results.map((r) => r.error?.message).find(Boolean) ?? "").replace(/\x1b\[[0-9;]*m/g, "").trim().split("\n").slice(0, 5).join("\n") }));
  /** The browser tests that did not end: Playwright marks them "interrupted" in its report when the gate stops it. */
  const browserUnfinished = () => reportSpecs().filter((x) => x.results.some((r) => r.status === "interrupted")).map((x) => `${x.file}:${x.line} ${x.title}`);
  /** A test run that the script stopped: the limit that it passed, and the tests that did not end. Null for a run that ended. */
  const stopped = (r) => (r.silent || r.timedOut ? { limit: r.silent ? `printed no line for ${config.timeoutMinutes.silent} minutes` : `passed its time limit of ${config.timeoutMinutes.gate} minutes`, tests: [...rustUnfinished(r.out), ...browserUnfinished()] } : null);
  const limits = { cwd: root, silentMs: config.timeoutMinutes.silent * 60_000, timeoutMs: config.timeoutMinutes.gate * 60_000 };
  const hasTag = (test, tag) => test.tags.some((t) => t.replace(/^@/, "") === tag) || new RegExp(`@${tag}(?![A-Z0-9-])`).test(test.title);
  const failureList = (failed) => failed.map((f) => `- ${f.file}:${f.line} ${f.title}${f.crate ? ` (crate ${f.crate})` : ""}${f.error ? `\n${f.error.replace(/^/gm, "    ")}` : ""}`).join("\n");
  /** Add the tests that failed and then passed two runs to harness/out/flaky.json. */
  const addFlaky = (id, tests) => writeFileSync(join(out, "flaky.json"), `${JSON.stringify([...json(join(out, "flaky.json"), []), ...tests.map((test) => ({ at: stamp(), item: id, test }))], null, 2)}\n`);

  /** The gate runs once for each step: the suite commands, then the checks on the tests. It gives the first failure.
   * Its evidence is the latest test report and harness/out/gate.log. */
  function gate(id, allowFocus = false, requireReport = false) {
    const at = stamp(), window = windowAt(), changes = changedFiles();
    const files = allowFocus && focus(id, changes), scope = files ? "focused" : "full";
    const browserCommand = files ? withFiles(config.focusedTest, files) : config.gate.at(-1);
    // Only explicitly independent checks overlap. The existing watchdog owns their whole process group.
    // The scripts read metadata and sources. Clippy is the only writer. Join all before any other build.
    const parallel = config.parallelChecks ?? [];
    const commands = config.gate.slice(0, -1).filter((c) => !parallel.includes(c));
    if (parallel.length) commands.unshift([
      ...parallel.map((c, i) => `(${c}) & check${i}=$!`), "status=0",
      ...parallel.map((_, i) => `wait "$check${i}" || status=1`), 'exit "$status"',
    ].join("\n"));
    const logPath = join(out, "gate.log");
    writeFileSync(logPath, "");
    let bypasses = 0;
    const flaky = [];
    // A re-implementation changes no test, so the gate also runs the Rust tests. A test item: the gate also runs its changed Rust test targets once, in the shared target/.
    const rust = id && !rework(id) && (config.daily || testOnly(id)) ? rustTests(changes, !!config.daily) : [];
    // The failure list of each try stays in harness/out/<ID>/, with the phase and the try in its name.
    const fail = (result) => {
      const s = loadState();
      if (id) { mkdirSync(join(out, id), { recursive: true }); writeFileSync(join(out, id, `failures-${s?.item.id === id ? `${s.phase}-${s.attempt}` : "gate"}.txt`), `${result.why}\n`); }
      return result;
    };
    const proof = id ? proofFor(id) : null;
    commands.push(browserCommand, ...rust);
    if (rework(id)) commands.push(...(config.reworkGate ?? []));
    else if (proof) commands.push(proof);
    for (const command of commands) {
      if (config.results) rmSync(join(root, config.results), { force: true });
      // gate.log has the load average of the computer at the start and at the end of each command. The runner adds it after each failed test.
      const at = stamp(), load = { start: loadAverage() };
      let r = watch(command, { ...limits, env: rust.includes(command) ? { CARGO_TARGET_DIR: join(root, "target") } : {} });
      load.end = loadAverage();
      writeFileSync(logPath, `$ ${command}\n${LOAD} at the start: ${load.start}\n${r.out}\n${LOAD} at the end: ${load.end}\n`, { flag: "a" });
      // The time of the suite beside the run before: a relation, not a budget (owner rule: no hard numbers for non-functional requirements).
      if (!files && command === browserCommand) writeFileSync(join(out, "suite.json"), `${JSON.stringify({ at, seconds: r.seconds, before: json(join(out, "suite.json"), null)?.seconds ?? null, ok: r.ok, load })}\n`);
      const stop = stopped(r);
      if (stop) return fail({ ok: false, cause: "gate-time", why: `ERROR: a command of the ${scope} test run ${stop.limit}, and the script stopped it: ${command}. The full output is in harness/out/gate.log.\n${stop.tests.length ? `These tests did not end:\n${stop.tests.map((t) => `- ${t}`).join("\n")}` : tail(r.out)}` });
      const failed = r.ok ? [] : [...failedTests(), ...rustFailures(r.out)];
      // Triage: failed tests of other items, in files that the change does not touch, run again twice. Two passes make them flaky, not a fault.
      // A browser test runs again with the triage command. A Rust test runs again twice with the arguments that cargo test gives for its target.
      const own = id ? [id, parentOf(id)] : [], changed = changedFiles();
      const browser = failed.filter((f) => !("rerun" in f)), rustFailed = failed.filter((f) => "rerun" in f);
      const cargoTarget = /^(?:-p [\w.-]+ )?--(?:lib|doc|(?:test|bin|bench|example) [\w.-]+)$/;
      if (!r.ok && !files && id && config.triage && failed.length && failed.every((f) => f.file && !own.some((t) => hasTag(f, t)) && !changed.includes(f.file)) && rustFailed.every((f) => config.rustTriage && cargoTarget.test(f.rerun))) {
        const targets = [...new Set(rustFailed.map((f) => f.rerun))].map((rerun) => config.rustTriage.replace("{rerun}", rerun).replace("{tests}", () => rustFailed.filter((f) => f.rerun === rerun).map((f) => quote(f.title)).join(" ")));
        const reruns = [...(browser.length ? [config.triage.replace("{tests}", () => browser.map((f) => quote(`${f.file}:${f.line}`)).join(" "))] : []), ...targets.flatMap((t) => [t, t])];
        const again = reruns.map((rerun) => {
          const a = watch(rerun, limits);
          writeFileSync(logPath, `$ ${rerun} (the failed tests of other items run again twice)\n${a.out}\n`, { flag: "a" });
          return a;
        });
        if (again.every((a) => a.ok)) {
          r = { ...r, ok: true, seconds: again.reduce((n, a) => n + a.seconds, r.seconds) };
          const tests = failed.map((f) => `${f.file}:${f.line} ${f.title}`);
          flaky.push(...tests);
          addFlaky(id, tests);
          bypasses += 1;
          log(`${id}: flaky: ${flaky.join("; ")}`);
          log(`BYPASS ${id} full test run: the failed tests of other items passed two runs; replaced 1 write-code try`);
        }
      }
      if (!r.ok) return fail({ ok: false, cause: "gate-suite", why: `ERROR: a command of the ${scope} test run failed: ${command}. The full output is in harness/out/gate.log.\n${failed.length ? `The failed tests:\n${failureList(failed)}` : tail(r.out)}` });
      if ((files || requireReport) && command === browserCommand) {
        const specs = reportSpecs();
        const passed = new Set(specs.filter((x) => x.ok && x.results.some((t) => t.status === "passed")).map((x) => x.file));
        if (requireReport && (!passed.size || specs.some((x) => !x.ok))) return fail({ ok: false, why: "The suite needs a fresh passing report." });
        const missing = files ? files.filter((f) => !passed.has(f)) : [];
        if (missing.length) return fail({ ok: false, cause: "gate-suite", why: `No passing result in the focused test run for: ${missing.join(", ")}.` });
      }
    }
    return testGuard(id) ?? { ok: true, bypasses, flaky, proof: { scope, window, at } };
  }

  function testGuard(id) {
    for (const file of specs("")) {
      if (/\b(test|it|describe)\.(only|skip|fixme)\s*\(/.test(read(file))) return { ok: false, why: `ERROR: ${file} has a test with only, skip or fixme.` };
    }
    for (const [file, hash] of Object.entries(has(locksPath) ? JSON.parse(read(locksPath)) : {})) {
      if (!has(file) || sha(read(file)) !== hash) return { ok: false, cause: "guard", why: `ERROR: the locked test ${file} changed or is gone. Only the test agent can change a test. Put the file back as it was.` };
    }
    const why = planCheck(id);
    if (why) return { ok: false, why };
  }

  /** The checks of the plan: one folder for each item, no folder of a step when no step runs,
   * and each done workflow (and the item that the step builds) has a test with its tag. The reason of the first failure, or null. */
  function planCheck(id) {
    const problem = plan.problem(root, loadState()?.item.id);
    if (problem) return problem;
    const list = items();
    for (const it of list.filter((i) => i.done || i.id === id)) {
      const sliced = list.some((x) => x.parent === it.id);
      // A re-implementation needs a test with its tag since REWORK-PATH. A re-implementation that was done before has none, so the gate checks only the item that it builds.
      if (config.needsTest.includes(it.section) && !sliced && !(isRework(it) && it.id !== id) && !isTestItem(it) && !proofFor(it.id) && testFiles(it.id).length === 0) return `ERROR: no test in ${config.testDir} has the tag @${it.id}.`;
    }
    return null;
  }

  // The mutation tests of the crate tests (owner, 2026-12-18). cargo mutants changes the code of the item in this checkout, one mutant after the other,
  // and runs the tests of its crate. Only the script runs it, after the test run and while no agent works.
  const guardPath = join(out, "mutants-guard.json");
  /** Each file of the last mutation run gets back its content from before the run, also after a stop or a kill of the run. git keeps that content as a blob. */
  function restoreMutants() {
    const restored = [];
    for (const [file, blob] of Object.entries(json(guardPath, {}))) {
      if (git(`hash-object -- ${quote(file)}`).out.trim() === blob) continue;
      const saved = git(`cat-file blob ${quote(blob)}`);
      if (!saved.ok) throw new Error(`Cannot restore ${file} after the mutation tests.`);
      write(file, saved.out);
      restored.push(file);
      log(`mutants: ${file} goes back to its content before the mutation run`);
    }
    rmSync(guardPath, { force: true });
    return restored;
  }

  function withMutants(files, run) {
    const blobs = files.map((file) => {
      const r = git(`hash-object -w -- ${quote(file)}`);
      if (!r.ok) throw new Error(`Cannot save ${file} for the mutation tests.`);
      return [file, r.out.trim()];
    });
    let r, restored;
    try {
      writeFileSync(guardPath, JSON.stringify(Object.fromEntries(blobs)));
      r = run();
    } finally { restored = restoreMutants(); }
    return { r, restored };
  }

  /** Each hunk must insert complete test cases. Even an insertion into a helper can change the meaning of an old check. */
  function addsTests(file, before, after) {
    const diff = git(`diff -U1 --no-color --no-ext-diff --no-textconv ${quote(before)} ${quote(after)}`);
    const old = file.endsWith(".rs") ? git(`cat-file blob ${quote(before)}`) : null;
    if (!diff.ok || (old && !old.ok)) return false;
    const lines = old?.out.split("\n"), hunks = diff.out.split(/^@@ -/m).slice(1);
    const cases = file.endsWith(".rs")
      ? /^\n*(?:(?:\/\/.*\n)*(?:#\[test\]\s+fn|#\[tokio::test\]\s+async fn) \w+\(\)(?: -> [^\n{]+)? \{(?:[^{}\n]*|\n(?:[ \t].*\n|\n)*)\}\n+)+$/
      : /^\n*(?:(?:\/\/.*\n)*test\([^;\n]+=> \{\n(?:[ \t].*\n|\n)*\}\);\n+)+$/;
    return hunks.length > 0 && hunks.every((hunk) => {
      const h = hunk.slice(hunk.indexOf("\n") + 1);
      const insertion = h.replace(/^ .*\n/, "").replace(/\n .*\n$/, "\n");
      if (/^[^+]/m.test(insertion)) return false;
      let text = insertion.replace(/^\+/gm, "");
      // When a new case precedes another, git can keep the first #[test] as context.
      const tag = "#[test]\n";
      const shared = h.startsWith(` ${tag}`) && text.endsWith(tag);
      if (shared) text = tag + text.slice(0, -tag.length);
      // With -U1 the first old line is the context before the insertion. Do not split Rust attributes, even before a shared #[test].
      if (lines && h.startsWith(" ")) {
        let i = parseInt(hunk, 10) - (shared ? 2 : 1);
        while (i >= 0 && !lines[i].trim()) i--;
        if (i >= 0 && !/[;}]\s*$/.test(lines[i].split("//")[0])) return false;
        // Accept this platform guard only on one documented async test appended after the last case.
        // Only unchanged blanks and plain line comments can follow it in the old file.
        if (hunks.length === 1 && !shared && lines[i] === "}"
          && lines.slice(i + 1).every((line) => /^\s*(?:\/\/(?![!/]).*)?$/.test(line))
          && /^\n*(?:\/\/\/ .+\n)+#\[cfg\(unix\)\]\n#\[tokio::test\]\nasync fn \w+\(\) \{\n(?:[ \t].*\n|\n)*\}\n+$/.test(text)) return true;
      }
      return cases.test(text);
    });
  }

  /** Compare the item, HEAD and everything except the generated locks and independent test additions.
   * The active item keeps the blob names of its changed test files. For a first edit, compare with the blob at HEAD. */
  function mutationBaseline(id, previous, identity) {
    const head = git("rev-parse HEAD"), diff = git("diff HEAD --no-renames --no-ext-diff --no-textconv --no-color --full-index -- . ':(exclude)plan' ':(exclude)harness/locks.json'");
    if (!head.ok || !diff.ok) return {};
    const inputs = [id, parentOf(id), head.out, identity], tests = {};
    let reuse = !!previous?.tests;
    for (const change of diff.out.split(/^diff --git /m)) {
      const m = /^a\/(crates\/[^/]+\/tests\/[^/]+\.rs|e2e\/workflows\/[^/]+\.spec\.ts) b\/\1\n(?:new file mode 100644\n)?index ([\da-f]+)\.\.([\da-f]+)/.exec(change);
      if (!m) { inputs.push(sha(change)); continue; }
      const [, file, original, after] = m, blob = git(`hash-object -w -- ${quote(file)}`);
      if (!blob.ok || blob.out.trim() !== after) return {};
      tests[file] = after;
      const before = previous?.tests?.[file] ?? original;
      if (reuse && before !== after && !/^0+$/.test(before)) reuse = addsTests(file, before, after);
    }
    const key = sha(inputs.join("\n"));
    return { baseline: { key, tests }, reuse: reuse && previous.key === key && Object.keys(previous.tests).every((file) => file in tests) };
  }

  // Only named coordination helpers with a direct gate on the whole function. Never inspect its body for a gate.
  function testHelper(m, lines, coordination) {
    const fn = m.function, allowed = coordination?.[m.file];
    // cargo-mutants can run a field deletion despite --re. Keep it in the selection and check its result.
    if (!Array.isArray(allowed) || !allowed.includes(fn?.function_name) || !m.genre || m.genre === "StructField") return false;
    const first = fn.span?.start?.line, last = fn.span?.end?.line, at = m.span?.start?.line, end = m.span?.end?.line;
    if (![first, at, end, last].every(Number.isInteger) || first < 1 || first > at || at > end || end > last || last > lines.length) return false;
    // The function span starts at its first doc comment or attribute. Stop at the declaration.
    let gated = false;
    for (let i = first - 1; i < at; i++) {
      const line = lines[i].trim();
      if (!line || line.startsWith("//")) continue;
      if (/^#\[cfg\(\s*feature\s*=\s*"test-support"\s*\)\]$/.test(line)) gated = true;
      else {
        const decl = /^(?:pub(?:\(\w+\))?\s+)?(?:async\s+)?fn\s+(\w+)\s*\(/.exec(line);
        return gated && decl?.[1] === fn.function_name.split("::").at(-1);
      }
    }
    return false;
  }

  /** Run the current selection after the test run. A retry can reuse only conclusive results of this item (owner, 2026-12-20). */
  function mutate(s, W, increment = null) {
    const id = s.item.id, previous = s.mutation, policy = mutation.practices(config.mutants ?? {});
    delete s.mutation;
    // A merged increment is already committed. Never stage it or compare it to the current main tip.
    if (!increment && !git("add -A -N").ok) throw new Error("Cannot find the files for the mutation tests.");
    const files = (increment?.files ?? changedFiles()).filter((f) => /^crates\/[^/]+\/src\/.+\.rs$/.test(f) && has(f));
    if (increment && files.length && !config.mutants) throw new Error("No mutation checks configured for the Rust changes.");
    if (!config.mutants || !files.length) return null;
    const dir = increment ? join(out, id, increment.attempt) : join(out, id);
    const diff = join(dir, "mutants.diff"), env = { CARGO_TARGET_DIR: join(root, "target") };
    mkdirSync(dir, { recursive: true });
    const range = increment ? `--no-color --no-renames --no-ext-diff --no-textconv ${increment.base} ${increment.commit}` : "HEAD";
    const changes = git(`diff ${range} -- ${files.map(quote).join(" ")}`);
    if (!changes.ok) throw new Error(`Cannot make the diff for the mutation tests.\n${changes.out}`);
    if (increment && !changes.stdout) throw new Error("The merged Rust change has no diff.");
    writeFileSync(diff, changes.stdout);
    const fill = (command, folder = dir) => command.replace("{diff}", () => quote(diff)).replace("{out}", () => quote(folder));
    // The equivalent mutants: the exclude list in .cargo/mutants.toml takes them out of the list.
    const list = (extra) => {
      const r = sh(`${fill(config.mutants.list)}${extra}`, { cwd: root, env });
      if (!r.ok) throw new Error(`Cannot list the mutants.\n${tail(r.out, 20)}`);
      return r.stdout;
    };
    const names = (extra) => list(extra).split("\n").filter(Boolean);
    const coordination = config.mutants.coordination ?? {}, details = JSON.parse(list(" --no-config --json"));
    if (!Array.isArray(details)) throw new Error("Invalid list of mutants.");
    const all = details.map((m) => m.name), configured = names("");
    const listed = new Set(all), results = new Map(), proofs = new Map();
    if (listed.size !== all.length || new Set(configured).size !== configured.length
      || all.some((name) => !files.includes(/^([^:]+):\d+:\d+: /.exec(name)?.[1]))
      || configured.some((name) => !listed.has(name))) throw new Error("Cannot reconcile the lists of mutants.");
    const testOnly = new Set(), helpers = new Set();
    for (const [file, group] of Map.groupBy(details, (m) => m.file)) {
      if (!files.includes(file)) throw new Error(`Unexpected mutation file: ${file}`);
      const lines = coordination[file] ? read(file).split("\n") : [];
      for (const m of group) {
        const { line, column } = m.span.start;
        if (!Number.isInteger(line) || !Number.isInteger(column) || !m.name.startsWith(`${file}:${line}:${column}: `))
          throw new Error(`Invalid mutant: ${m.name}`);
        if (!testHelper(m, lines, coordination)) continue;
        testOnly.add(m.name);
        helpers.add(`${file}:${m.function.span.start.line}: ${m.function.function_name}`);
      }
    }
    for (const helper of helpers) log(`${id} test-only helper: ${helper}`);
    const kept = configured.filter((name) => !testOnly.has(name)), equivalent = all.length - testOnly.size - kept.length;
    const byName = new Map(details.map((m) => [m.name, m])), selectedDetails = kept.map((n) => byName.get(n));
    const crateOf = (name) => name.split("/")[1], sourceOf = (name) => name.split(":")[0];
    const historyPath = join(out, "mutant-history.json"), saved = json(historyPath, null);
    const history = saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
    const first = mutation.firstSelection(selectedDetails, policy, history);
    // Neither new tool versions nor a change of runner can inherit a successful result.
    const tool = config.mutants.nextest, options = { cwd: root, env };
    const available = process.env.HARNESS_NEXTEST === "1" && tool?.available && tool.docs && sh(tool.available, options);
    const versions = /^cargo mutants\b/.test(config.mutants.run)
      ? sh("cargo --version && rustc -vV && cargo mutants --version", options) : { ok: true };
    const environment = Object.entries(process.env).filter(([k]) => /^(PATH$|HARNESS_NEXTEST$|CARGO|RUST|NEXTEST)/.test(k)).sort();
    const identity = versions.ok && mutation.checksum([config, process.version, environment, versions.stdout, available?.ok, available?.stdout,
      sha(readFileSync(join(HERE, "run.mjs"))), sha(readFileSync(join(HERE, "mutation.mjs")))]);
    const { baseline, reuse } = increment ? {} : mutationBaseline(id, previous, identity);
    if (identity && reuse) mutation.resume(previous, baseline.key, kept, results, proofs);

    // A retry of an interrupted command is stricter than the existing test-addition rule above.
    // Bind even test additions, configuration, the complete selection and the exact merged increment.
    const checkpoint = join(out, id, "mutation-checkpoint.json"), enabled = (name) => policy(crateOf(name)).checkpoints;
    const inputs = increment ? [id, increment.base, increment.commit, increment.files] : baseline;
    const key = identity && inputs && kept.some(enabled) && mutation.checksum([inputs, identity, kept, sha(changes.stdout)]);
    if (key) mutation.resume(json(checkpoint, null), key, kept.filter(enabled), results, proofs);
    const saveProgress = () => {
      if (key && results.size < kept.length) mutation.save(checkpoint, mutation.snapshot({ key }, results, proofs, enabled));
      else rmSync(checkpoint, { force: true });
    };
    const publishResults = () => {
      const practice = mutation.evidence(selectedDetails, first, results, proofs);
      mutation.save(join(dir, "practice.json"), practice);
      if (increment) Object.assign(increment, { practice, selected: kept, results: Object.fromEntries(results) });
      if (kept.some((n) => policy(crateOf(n)).history)) {
        for (const name of kept) if (policy(crateOf(name)).history) {
          const { status, detectors } = practice.faults[name];
          history[name] = { status, detectors: detectors ?? history[name]?.detectors ?? [] };
        }
        mutation.save(historyPath, history);
      }
      log(`${id} mutation practice: first pass ${practice.firstPass}, full selection ${practice.full}`);
      return practice.groups;
    };

    // Probe the unmodified tree once per crate. Nextest does not run doc tests.
    const ms = config.timeoutMinutes.mutants * 60_000, separate = new Set(files.map(crateOf)).size > 1;
    const profiles = new Map();
    if (available?.ok) {
      const tests = (increment?.files ?? Object.keys(baseline?.tests ?? {})).filter((file) =>
        /^crates\/\w[\w-]*\/tests\/\w[\w-]*\.rs$/.test(file) && has(file));
      for (const [crate, pending] of Map.groupBy(kept.filter((n) => !results.has(n)), crateOf)) {
        const binaries = tests.filter((f) => crateOf(f) === crate).map((f) => basename(f, ".rs"));
        const rules = mutation.priorities(pending, policy(crate).history ? history : {}, binaries);
        if (!rules.length) continue;
        const docs = sh(tool.docs.replace("{crate}", () => quote(crate)), { cwd: root, env });
        if (!docs.ok || docs.stdout?.trim() !== "0 tests, 0 benchmarks") continue;
        profiles.set(crate, rules);
        log(`${id} nextest priority for ${crate}: ${rules.filter((s) => s.startsWith("filter")).join(", ")}`);
      }
    }
    // cargo-mutants 27.1.0 can emit field deletions despite --re. Account for these in every restricted batch.
    let fields;
    const forced = () => {
      if (!fields) {
        fields = names(" --re '^$'");
        if (fields.some((name) => !byName.has(name) || testOnly.has(name) || !configured.includes(name)))
          throw new Error("Unexpected field deletion in the mutation selection.");
      }
      return fields;
    };
    // A file with a forced deletion must not straddle passes: a second result could hide a survivor.
    if (first.size < kept.length) {
      const together = new Set(forced().map(sourceOf));
      for (const name of kept) if (together.has(sourceOf(name))) first.add(name);
    }
    const expand = (requested) => {
      if (!requested.length || requested.length === configured.length) return requested;
      const paths = new Set(requested.map(sourceOf)), batch = new Set(requested);
      for (const name of forced()) if (paths.has(sourceOf(name))) batch.add(name);
      return [...batch];
    };
    const run = (crate, selected, folder) => {
      for (const name of selected) { results.delete(name); proofs.delete(name); }
      const result = join(folder, "mutants.out"), reportPath = join(result, "outcomes.json");
      mkdirSync(folder, { recursive: true });
      let command = fill(config.mutants.run, folder);
      const priority = profiles.get(crate);
      if (priority) {
        const path = join(folder, "priority.toml");
        writeFileSync(path, ["[profile.desk]", "test-threads = 1", "fail-fast = true", "retries = 0", "", ...priority].join("\n"));
        command += ` --test-tool nextest --cargo-test-arg=--config-file=${quote(path)} --cargo-test-arg=--profile=desk`
          + " --cargo-test-arg=--ignore-default-filter --cargo-test-arg=--no-tests=fail";
      }
      if (selected.length < configured.length) {
        for (const file of new Set(selected.map(sourceOf))) command += ` --file ${quote(file)}`;
        const pattern = selected.map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
        command += ` --re ${quote(`^(?:${pattern})$`)}`;
      }
      const runId = process.env.HARNESS_EVENT_RUN;
      const batch = runId && { run: runId, out, session, item: id, crate, selected, nextest: !!priority };
      if (batch) publish(batch, { type: "batch", item: id, crate, total: selected.length }, `${id} ${crate} 0/${selected.length}`);
      const started = Date.now();
      const { r, restored } = withMutants(files, () => watch(command, { cwd: root, env, silentMs: ms, timeoutMs: ms, reportPath, batch }));
      writeFileSync(join(out, "gate.log"), `$ ${command}\n${r.out}\n`, { flag: "a" });
      const stopped = r.silent || r.timedOut;
      if (r.code === 4) return { failed: `ERROR: the tests of the crates that the item changes fail with no mutation. The full output is in harness/out/gate.log.\n${tail(r.out, 30)}` };
      const interrupted = !stopped && ![0, 2, 3].includes(r.code);
      const failure = `The mutation tests did not run: ${command} gave the exit code ${r.code}.\n${tail(r.out, 20)}`;
      const cargo = (retry) => {
        profiles.delete(crate);
        log(`${id} nextest did not report a test failure for ${crate}. Retry with Cargo.`);
        const expanded = expand(retry);
        if (expanded.some((name) => ["survived", "noUi", "timeout", "timeoutUi"].includes(results.get(name))))
          return { inconclusive: "A retry with Cargo would replace an unresolved field deletion." };
        return run(crate, expanded, join(folder, "cargo"));
      };
      const report = json(reportPath, null), start = Date.parse(report?.start_time);
      if (!(start >= started && start <= Date.now()) || !Array.isArray(report.outcomes)) {
        if (interrupted) throw new Error(failure);
        if (!stopped) return priority ? cargo(selected) : { inconclusive: "The mutation report is missing or invalid." };
        // With no report, only a file that the guard restored can identify a single interrupted mutant.
        if (!existsSync(reportPath) && selected.length === 1 && restored.some((f) => selected[0].startsWith(`${f}:`))) results.set(selected[0], "timeout");
        return { stopped };
      }
      const pending = new Set(selected), missed = [], invalid = [], logs = new Set();
      for (const o of report.outcomes) {
        if (o?.scenario === "Baseline" && o.summary === "Success") continue;
        const { name, file } = o?.scenario?.Mutant ?? {};
        if (!pending.delete(name) || !files.includes(file) || !name.startsWith(`${file}:`)) throw new Error(`Unexpected mutation result: ${name}`);
        if (o.log_path && logs.has(o.log_path)) return { inconclusive: `Two mutation results use the same log: ${o.log_path}.` };
        logs.add(o.log_path);
        const proof = mutation.classify(result, o, !!priority, started, byName.get(name).diff);
        if (proof.issue) {
          if (!priority) return { inconclusive: `The mutation result is inconclusive for ${name}.\n${proof.issue}` };
          invalid.push(name);
          continue;
        }
        results.set(name, proof.status);
        proofs.set(name, { ...proof, runner: priority ? "nextest" : "cargo" });
        if (proof.status === "noUi") missed.push(o);
      }
      if (interrupted) {
        // Do not promote a failed command to a completed run, even if its report claims success.
        if (pending.size && !invalid.length) saveProgress();
        publishResults();
        throw new Error(failure);
      }
      const uiStopped = !stopped && missed.length && uiCatches(id, result, missed, results, proofs, ms);
      for (const o of missed) {
        const { name } = o.scenario.Mutant;
        proofs.get(name).status = results.get(name);
      }
      if (stopped || uiStopped) return { stopped: true };
      if (priority && (invalid.length || pending.size)) return cargo([...invalid, ...pending]);
      return { stopped: false };
    };
    const withResult = (status) => kept.filter((name) => results.get(name) === status);
    for (let attempt = 0; ; attempt++) {
      const selected = expand(withResult(undefined)), reused = kept.length - selected.length, started = Date.now();
      let stopped = false, failed;
      // Complete the first pass in every crate before starting any remainder. Never grant proof for a pass alone.
      batches: for (const initial of [true, false]) {
        const pass = selected.filter((name) => first.has(name) === initial);
        for (const [crate, group] of Map.groupBy(pass, crateOf)) {
          const folder = separate ? join(dir, "crates", crate) : dir;
          const batch = run(crate, group, initial ? folder : join(folder, "remainder"));
          if (batch.inconclusive) {
            rmSync(checkpoint, { force: true });
            publishResults();
            return batch;
          }
          ({ stopped, failed } = batch);
          if (!failed) saveProgress();
          if (stopped || failed) break batches;
        }
      }
      const survived = withResult("survived"), noUi = withResult("noUi"), missing = withResult(undefined);
      const crate = withResult("timeout"), ui = withResult("timeoutUi"), timedOut = [...crate, ...ui];
      log(`${id} mutation selection: selected ${selected.length}, reused ${reused}, timeouts ${timedOut.length} (crate ${crate.length}, UI ${ui.length}), missing ${missing.length}, without UI results ${noUi.length}`);
      log(`${id} mutants: mutants ${kept.length}, caught ${withResult("caught").length}, caught by UI tests ${withResult("caughtUi").length}, survived ${survived.length}, unviable ${withResult("unviable").length}, equivalent ${equivalent}${testOnly.size ? `, test-only ${testOnly.size}` : ""}, minutes ${Math.round((Date.now() - started) / 60_000)}, W ${k(attempt ? 0 : W)}${stopped ? `, stopped at the time limit of ${config.timeoutMinutes.mutants} minutes` : ""}`);
      // An interrupted round with timeouts and gaps goes back to the test agent. Otherwise retry gaps and timeouts together.
      if (failed || survived.length || noUi.length || !missing.length || (stopped && timedOut.length) || attempt >= config.mutants.attempts) {
        const groups = publishResults();
        if (identity && baseline && !failed) s.mutation = mutation.snapshot(baseline, results, proofs);
        if (increment && stopped) return { inconclusive: "The mutation run stopped before it finished." };
        rmSync(checkpoint, { force: true });
        return { failed, survived, noUi, missing, timedOut, groups };
      }
      for (const name of timedOut) results.delete(name);
    }
  }

  /** The mutants that the UI tests of the item catch: the tests with the tag of the item or of its parent. For each mutant, the script applies its diff
   * in this checkout, runs these tests, and gives the file its content back. A run that ends at the time limit of the mutation tests stops the check. */
  function uiCatches(id, result, missed, results, proofs, timeoutMs) {
    const tags = [...new Set([id, parentOf(id)])], files = [...new Set(tags.flatMap(testFiles))];
    if (!config.mutants.ui || !files.length) return false;
    const command = withFiles(config.mutants.ui.replace("{tags}", `(${tags.map((t) => `@${t}`).join("|")})(?![A-Z0-9-])`), files);
    for (const o of missed) {
      const { name, file } = o.scenario.Mutant;
      results.delete(name);
      if (!/^diff\/[^/\r\n]+\.diff$/.test(o.diff_path)) continue;
      const { r } = withMutants([file], () => {
        const applied = sh(`patch --quiet ${quote(file)} ${quote(join(result, o.diff_path))}`, { cwd: root });
        if (!applied.ok) throw new Error(`Cannot apply ${name}.\n${applied.out}`);
        if (config.results) rmSync(join(root, config.results), { force: true });
        return watch(command, { cwd: root, silentMs: config.timeoutMinutes.silent * 60_000, timeoutMs });
      });
      writeFileSync(join(out, "gate.log"), `$ ${command} (mutant ${name})\n${r.out}\n`, { flag: "a" });
      const specs = reportSpecs();
      if (r.timedOut || r.silent || specs.some((x) => x.results.some((t) => t.status === "timedOut"))) results.set(name, "timeoutUi");
      else if (r.ok && specs.some((x) => x.ok && x.results.some((t) => !t.status || t.status === "passed"))) results.set(name, "survived");
      else if (r.code === 1) {
        const failed = specs.filter((x) => x.ok === false && files.includes(x.file) && x.title &&
          x.results.some((t) => t.status === "failed" || (!t.status && t.error)));
        if (failed.length) {
          results.set(name, "caughtUi");
          proofs.get(name).uiFailures = failed.map(({ file, title }) => ({ file, title }));
        }
      }
      if (r.timedOut) return true;
    }
    return false;
  }

  /** DOCS-PUSH: a push that changes only the docs and the harness runs the harness tests and the browser tests that read a changed file,
   * not the full suite. It gives null for each other push: the gate then runs the full suite (Q54). */
  function docsGate() {
    const diff = config.push ? git(`diff --name-only ${config.push.remote}/${config.push.branch} HEAD`) : null;
    const files = diff?.ok ? diff.out.split("\n").filter(Boolean) : [];
    if (!files.length || !files.every((f) => DOCS.test(f))) return null;
    const why = planCheck(null);
    if (why) return { ok: false, why };
    const readers = specs("").filter((spec) => read(spec).split("\n").some((line) => !COMMENT.test(line) && files.some((f) => line.includes(basename(f)))));
    const commands = [...(config.docsGate ?? []), ...(readers.length ? [withFiles(config.itemTest, readers)] : [])];
    log(`test run: the push changes only ${files.join(", ")}. The script runs ${commands.join(" and ")}, not the full test run.`);
    const logPath = join(out, "gate.log");
    writeFileSync(logPath, "");
    // The harness tests print no line until they end, so only the browser tests have the limit of silence.
    const gateMs = config.timeoutMinutes.gate * 60_000;
    for (const command of commands) {
      const r = watch(command, { cwd: root, silentMs: readers.length && command === commands.at(-1) ? config.timeoutMinutes.silent * 60_000 : gateMs, timeoutMs: gateMs });
      writeFileSync(logPath, `$ ${command}\n${r.out}\n`, { flag: "a" });
      if (!r.ok) return { ok: false, why: `ERROR: a command of the test run failed: ${command}. The full output is in harness/out/gate.log.\n${tail(r.out)}` };
    }
    return { ok: true, docs: true, proof: { scope: "docs", window: windowAt(), at: stamp() } };
  }

  /** Take back what only the script can change. It gives the reason when an agent changed a protected file. */
  function guard(s) {
    // A re-implementation: its write-tests step only adds tests and tags, and its write-code step changes no test.
    const addOnly = rework(s.item.id) && s.phase === "write-tests";
    // A test file differs when its content is not the content in the locks of the step: the write-tests step locked its new tests.
    const lock = s.lockText ? JSON.parse(s.lockText) : {};
    const differs = (f) => (f === locksPath ? (has(f) ? read(f) : null) !== s.lockText : !(f in lock) || !has(f) || sha(read(f)) !== lock[f]);
    const kept = rework(s.item.id) ? changedFiles().filter((f) => KEPT.test(f) && !(addOnly && TESTS.test(f)) && differs(f)) : [];
    const removed = addOnly ? removedChecks() : [];
    const tooling = toolingOf(itemOf(s.item.id));
    const product = testOnly(s.item.id) ? changedFiles().filter((f) => !TEST_ITEM_FILES.test(f) && !tooling.includes(f)) : [];
    if (s.lockText === null) rmSync(join(root, locksPath), { force: true });
    else if (!has(locksPath) || read(locksPath) !== s.lockText) write(locksPath, s.lockText);
    if (kept.length) return `ERROR: this item keeps the behavior, so it must not change a test: ${kept.join(", ")}. Put them back as they were.`;
    if (removed.length) return `ERROR: this item keeps the behavior: its tests only add checks and tags. These removed lines change or remove an existing check:\n${removed.map((l) => `- ${l.file}: ${l.text.trim()}`).join("\n")}\nPut them back as they were.`;
    if (product.length) return `ERROR: this item is a test item: it changes tests and not the product. Put these files back as they were: ${product.join(", ")}.`;
    const added = addedLines(), slow = nonFunctional(added), build = ownBuild(added), list = (ls) => ls.map((l) => `- ${l.file}: ${l.text.trim()}`).join("\n");
    if (build.length) return `ERROR: these added lines in e2e/ make a target folder of their own or run cargo:\n${list(build)}\nA test in e2e/ uses the shared target/. The script runs the Rust tests in the test run.\n${ONE_CHECKOUT}`;
    return slow.length ? `ERROR: these added lines of a test check a time, a sleep or an absolute count of frames:\n${list(slow)}\n${NON_FUNCTIONAL}` : null;
  }

  function commit(id, subject, body, proof) {
    git("add -A");
    writeFileSync(join(out, "message.txt"), `${subject}\n\n${body}\n`);
    const r = git(`commit -q -F "${join(out, "message.txt")}"`);
    if (!r.ok) throw new Error(`The commit failed:\n${tail(r.out)}`);
    const short = git("rev-parse --short HEAD").out.trim();
    log(`${id} committed: ${short}`);
    // The item carries its evidence through review. A split changes only the plan, never the full-run window.
    if (proof) markGatePass(proof);
    else if (road) markGatePass({ scope: "docs", window: windowAt(), at: stamp() });
    else if (config.push) {
      const docs = docsGate();
      if (!docs?.ok) throw new Error(docs?.why ?? "No verification for this tree.");
      markGatePass(docs.proof);
    }
    if (config.push) {
      const p = git(`push ${config.push.remote} HEAD:${config.push.branch}`);
      if (!p.ok) throw new Error(`The push failed. The script does not use force.\n${tail(p.out, 20)}`);
      log(`${id} pushed to ${config.push.remote}/${config.push.branch}`);
    }
    return short;
  }

  /** Add the question of a block to harness/out/QUESTIONS.md: the facts, the question, the recommendation of the agent and the commands for each answer.
   * The owner reads that one file. */
  function ask(id, why, answer) {
    const path = join(out, "QUESTIONS.md"), run = (command) => `\`node harness/run.mjs ${command} ${id}\``;
    const entry = [`## ${id} (blocked ${stamp().slice(0, 16)})`, "",
      "- Facts:", `  - ${why.split("\n")[0]} The reason is in \`harness/out/${id}/BLOCKED.md\`. The work is in \`git stash\` as "harness: ${id} blocked".`,
      `- Question: ${answer?.question ?? `how does ${id} go on?`}`,
      `- Recommendation: ${answer?.recommendation ?? "none. No agent gave a recommendation."}`,
      "- Commands for each answer:",
      rework(id) ? `  - A test must change: the mark "(re-implementation)" goes from the item text, then ${run("retry-from-zero")}. The item then takes the normal path with its write-tests step.` : `  - The owner allows a change in a locked test: ${run("change-locked-tests")}.`,
      `  - A decision for the code: the decision goes into \`DECISIONS.md\` or \`decisions/\`, then ${run("repair-code")}.`,
      `  - Start again from zero: ${run("retry-from-zero")}.`,
      "- Answer: write the command here. The item waits until then.", ""].join("\n");
    writeFileSync(path, `${existsSync(path) ? `${readFileSync(path, "utf8").trimEnd()}\n\n` : "# Questions for the owner\n\n"}${entry}`);
  }

  /** Put the failed work away. `git stash list` shows it. */
  function block(s, why, answer = null) {
    const id = s.item.id;
    mkdirSync(join(out, id), { recursive: true });
    writeFileSync(join(out, id, "BLOCKED.md"), `# ${id} is blocked\n\n${why}\n`);
    // The item keeps its W, its calls and its tries. change-locked-tests and repair-code add them to the new step.
    writeFileSync(join(out, id, "tally.json"), `${JSON.stringify({ ...s.tally, tries: (s.before?.tries ?? 0) + s.attempt, blocks: (s.before?.blocks ?? 0) + 1 }, null, 2)}\n`);
    ask(id, why, answer);
    // The item waits in open/ as at HEAD, and only its work goes into the stash.
    restorePlan();
    if (dirty()) {
      // The write-code step marks new files with `git add -N`, and `git stash` refuses such an entry.
      git("reset -q");
      const r = git(`stash push -u -m "harness: ${id} blocked"`);
      if (!r.ok) throw new Error(`The stash of the work of ${id} failed:\n${tail(r.out, 20)}`);
    }
    clearState();
    const p = progress();
    saveProgress({ ...p, blocked: [...new Set([...p.blocked, id])] });
    log(`${id} BLOCKED: ${why.split("\n")[0]}`);
    return { result: "blocked", id, why };
  }

  /** The run stops. The orchestrator owns the handover log, so the script writes no entry into the plan. */
  function stopWith(stop) {
    log(`STOP: ${stop}`);
    return { stop };
  }

  const start = () => ({ head: git("rev-parse HEAD").out.trim(), since: new Date().toISOString(), attempt: 1, feedback: "This is the first try.", fresh: true, lockText: has(locksPath) ? read(locksPath) : null, notes: [],
    cause: "first", tally: { workers: 0, scout: 0, orchestrator: 0, calls: 0, bypasses: 0 } });

  /** The next step. With no active step: check the tree, select the item and start its first phase. */
  function next(want) {
    restoreMutants();
    const active = loadState();
    if (active) return step(active);
    // Items that a different session does: the harness waits for them, so that only one session writes.
    const open = existsSync(join(out, "taken")) ? [] : (config.external ?? []).filter((id) => items().some((it) => baseOf(it) === id && !it.done));
    if (open.length) return { wait: `${open.join(", ")}: a different session does these items. Ask again in 10 minutes.`, minutes: 10 };
    reconcile();
    const base = start();
    if (config.daily && dirty()) return stopWith("Start the next item on a clean tree.");
    if (road && want !== road.item) return stopWith("The road has a different assignment.");
    if (!road && (!gatePassed() || (config.daily && json(fullPass, null)?.window !== windowAt()))) {
      log("smoke: the script does the full test run on the clean tree");
      const g = gate(null);
      if (!g.ok && progress().blocked.includes("REPAIR")) return stopWith("the full test run fails on a clean tree, and the repair-gate step did not work");
      if (!g.ok) { const s = { ...base, item: { id: "REPAIR", text: "The full test run fails on a clean tree." }, phase: "repair-gate", feedback: g.why }; saveState(s); return step(s); }
      markGatePass(g.proof);
    }
    const list = items();
    const wanted = want ? list.find((it) => it.id === want) : null;
    const n = want ? (wanted && !wanted.done ? { item: wanted } : { stop: `not open: ${want}` }) : nextItem(list, config, progress().blocked);
    if (!n.item) return stopWith(n.stop);
    const id = n.item.id;
    const s = { ...base, item: { id, text: n.item.text }, phase: needsTest(id) ? "scout" : "write-code", files: testFiles(id) };
    // Each slice uses the scout report of its parent, also after the commits of earlier slices (owner, 2026-12-18).
    const parent = n.item.parent, headFile = parent && join(out, parent, "scout-head"), report = parent && join(out, parent, "scout.md");
    const reuse = s.phase === "scout" && report && existsSync(report);
    if (reuse) {
      const head = existsSync(headFile) ? readFileSync(headFile, "utf8").trim().slice(0, 8) : "";
      mkdirSync(join(out, id), { recursive: true });
      writeFileSync(join(out, id, "scout.md"), `From the scout of ${parent}${head ? ` at ${head}` : ""}\n\n${readFileSync(report, "utf8")}`);
      s.phase = "write-tests";
    }
    saveState(s);
    log(`${id} START: ${n.item.text}`);
    if (reuse) bypass(`use the scout report of ${parent}`, "the scout step");
    return step(s);
  }

  /** The folders of the transcripts: Claude Code sessions of this checkout, and GitHub Copilot sessions (the scout). */
  // The script reads the logs of the Copilot CLI only when a role runs in it.
  const transcripts = () => ({ claude: config.transcripts ?? join(homedir(), ".claude/projects", root.replace(/[^A-Za-z0-9-]/g, "-")),
    copilot: Object.values(config.roles ?? {}).some((r) => inCopilot(r.model)) ? config.scoutTranscripts ?? join(homedir(), ".copilot/session-state") : "" });

  // The review sees each locked test of another item that the step changed: a file of the locks at HEAD that does not cover the item there.
  const lockedAtHead = () => { const r = git(`show HEAD:${locksPath}`); return r.ok ? Object.keys(JSON.parse(r.out)) : []; };
  function reviewState(s, extra) {
    const id = s.item.id;
    git("add -A -N");
    writeFileSync(join(out, id, "diff.patch"), git("diff HEAD -- . ':(exclude)plan'").out);
    const changed = changedFiles(), others = lockedAtHead().filter((f) => changed.includes(f) && !covers(git(`show HEAD:${quote(f)}`).out, id));
    const feedback = [extra.feedback, others.length ? `The step changed these locked tests of other items: ${others.join(", ")}. Check that each of them keeps each check.` : null].filter(Boolean).join("\n");
    return { treeAtReview: tree(), reviews: 0, ...extra, ...(feedback ? { feedback } : {}) };
  }

  // Prove the two frame checks on the migrated tests, not on a production diff. No result comes from history.
  function replayFrames(id, specs, stash = null) {
    const dir = join(out, id), receipt = join(dir, "replays.json"), before = tree();
    const record = { item: id, stash, tree: before, results: [] };
    mutation.save(receipt, record);
    const file = "crates/engine/src/tick.rs", test = specs?.[0]?.test, target = "blackout";
    const pair = [["Ticker::run", "frame 1: tick exited"], ["Ticker::swap", "frame 1: no handoff"]];
    if (id !== "FRAME-PROGRESS" || !Array.isArray(specs) || specs.length !== pair.length || !/^\w+$/.test(test)
      || !pair.every(([fn, reason], i) => specs[i]?.file === file && specs[i].function === fn && specs[i].diagnostic === reason
        && specs[i].target === target && specs[i].test === test) || !git(`diff --quiet HEAD -- ${file}`).ok
      || (stash && !git(`diff --quiet ${stash} -- . ':(exclude)plan'`).ok)) throw new Error("Unexpected frame replay inputs.");
    const options = { ...limits, env: { CARGO_TARGET_DIR: join(root, "target") } };
    const command = `cargo test -p engine --test ${target} -- ${test} --exact`;
    function run(logName, diagnostic) {
      const r = watch(command, options), logPath = join(dir, logName);
      rmSync(logPath, { force: true });
      writeFileSync(logPath, `$ ${command}\n${r.out}\n`, { flag: "wx" });
      const lines = r.out.split("\n"), failed = diagnostic !== undefined;
      const summary = failed ? "FAILED. 0 passed; 1 failed;" : "ok. 1 passed; 0 failed;";
      if (r.code !== (failed ? 101 : 0) || lines.filter((l) => l.trimStart().startsWith("Running tests/")).length !== 1
        || !r.out.includes(`Running tests/${target}.rs (`) || !lines.includes("running 1 test")
        || !lines.includes(`test ${test} ... ${failed ? "FAILED" : "ok"}`) || !r.out.includes(`test result: ${summary}`)) return false;
      if (!failed) return true;
      const failures = rustFailures(r.out);
      return failures.length === 1 && failures[0].title === test && failures[0].error.includes(diagnostic)
        && lines.every((line) => !line.startsWith("error") || line === `error: test failed, to rerun pass \`-p engine --test ${target}\``);
    }
    if (!run("replay-baseline.log")) throw new Error(`The unmodified ${target}::${test} did not pass.`);
    const list = sh(`cargo mutants --list --json --diff --file ${file}`, options);
    if (!list.ok) throw new Error(`Cannot list the frame mutations.\n${tail(list.out, 10)}`);
    const details = JSON.parse(list.stdout);
    // Accept only one hunk from the exact named function. Supply both file paths ourselves.
    const patches = specs.map((spec) => {
      const matches = details.filter((m) => m.name === spec.name), [m] = matches;
      const at = m?.span?.start, change = `replace ${spec.function} with ()`, header = `--- ${file}\n+++ ${change}\n`;
      const hunk = m?.diff?.startsWith(header) && m.diff.slice(header.length);
      if (matches.length !== 1 || m.file !== file || m.function?.function_name !== spec.function || !Number.isInteger(at?.line)
        || at.column !== 9 || spec.name !== `${file}:${at.line}:${at.column}: ${change}` || !hunk || !hunk.startsWith("@@ ")
        || /\n(?:@@ |--- |diff --git )/.test(hunk)) throw new Error(`Missing or invalid frame mutation: ${spec.name}`);
      return { line: at.line, patch: `--- a/${file}\n+++ b/${file}\n${hunk}` };
    });
    for (const [i, spec] of specs.entries()) {
      if (tree() !== before) throw new Error("The frame replay inputs changed.");
      const logName = `replay-${i + 1}.log`, { line, patch } = patches[i];
      const { r, restored } = withMutants([file], () => {
        const applied = spawnSync("git", ["apply", "--unidiff-zero", `--include=${file}`, "-"], { cwd: root, input: patch });
        if (applied.status !== 0 || !/^\s*\(\)(?: \/\* ~ changed by cargo-mutants ~ \*\/)?$/.test(read(file).split("\n")[line - 1]))
          throw new Error(`Cannot apply ${spec.name}.`);
        return run(logName, spec.diagnostic);
      });
      const clean = restored.includes(file) && tree() === before && git(`diff --quiet HEAD -- ${file}`).ok;
      record.results.push({ ...spec, log: logName, restored: clean, status: r && clean ? "caught" : "inconclusive" });
      mutation.save(receipt, record);
      if (!clean || !r) throw new Error(`Inconclusive frame replay: ${spec.name}. Check ${logName}.`);
    }
    return [`${target}::${test} passed before both separate replays. See harness/out/${id}/replays.json.`,
      ...record.results.map((p) => `${p.name}: caught (${p.diagnostic}). The harness restored the source. See ${p.log}.`)].join("\n");
  }

  function checkTests(s, replay) {
    const id = s.item.id;
    const broken = guard(s);
    if (broken) return { why: broken };
    lockTests();
    const started = Date.now(), g = gate(id, true);
    s.tally.bypasses += g.bypasses ?? 0;
    s.flaky = g.flaky ?? [];
    if (!g.ok) return g;
    const specs = replay?.specs ?? config.roads?.items?.[id]?.replays;
    const evidence = specs === undefined ? null : replayFrames(id, specs, replay?.stash);
    return { verification: g.proof, files: testFiles(id), lockText: read(locksPath), gateSeconds: Math.round((Date.now() - started) / 1000),
      feedback: [evidence, flakyLine(s.flaky), "The item is a test item: it changes tests and not the product, and it needs no workflow test with its tag. Blocker 3 applies to the changed tests: they still prove each check that they had. A change of the product is a blocker."].filter(Boolean).join("\n") };
  }

  // Scheduler only. Capture the original locks before applying the saved tests. No agent answer is fabricated.
  function reviewFixtures(id, { tries, blocks, ...tally }, restore, replay) {
    if (road?.item !== id || !testOnly(id) || loadState() || !progress().blocked.includes(id)) throw new Error("Not a blocked test assignment.");
    const s = { ...start(), item: { id, text: itemOf(id).text }, phase: "write-tests", before: { tries, blocks }, tally };
    restore();
    const checked = checkTests(s, replay);
    if (checked.why) throw new Error(checked.why);
    saveState({ ...s, ...reviewState(s, checked), phase: "review", since: new Date().toISOString() });
    retryFromZero(id);
  }

  /** Check the work of the active step. It gives the next step, or the result of the item. */
  function done() {
    restoreMutants();
    const s = loadState();
    if (!s) return { error: "No step is active. Run start-next-item." };
    // plan/ goes back to HEAD before the script reads it, and the item folder goes back to the folder of its step.
    restorePlan();
    if (itemOf(s.item.id)) plan.move(root, s.item.id, `_process/${s.phase}`);
    const id = s.item.id, answerPath = join(out, id, `${s.phase}-answer.json`);
    const answer = json(answerPath, null);
    if ((s.freehand || FREEHAND !== undefined) && (!answer || s.freehand?.answer !== sha(JSON.stringify(answer)))) return { error: "No verified Freehand answer. Run do-step --panes." };
    rmSync(answerPath, { force: true });
    log(`${id} ${s.phase} ${s.attempt}: ${answer ? (answer.status ?? answer.verdict ?? "answer") : "no answer"}`);
    const prompt = `harness/out/${id}/${s.phase}-prompt.md`, dirs = transcripts();
    const calls = freehandCalls(s.freehandSessions ?? [], s.since);
    const u = s.freehand ? tally(calls) : usage(dirs, prompt, s.since ?? "", calls);
    delete s.freehand;
    delete s.freehandSessions;
    const o = orchestratorUsage(dirs.claude, prompt, s.since ?? "");
    s.tally ??= { workers: 0, scout: 0, orchestrator: 0, calls: 0, bypasses: 0 };
    s.tally[s.phase === "scout" ? "scout" : "workers"] += u.W;
    s.tally.orchestrator += o.W;
    s.tally.calls += u.calls + u.agentCalls + o.calls;
    // The W of each step of the mutation route goes into the run line of the next mutation run.
    if (s.handBack?.cause === "mutants") s.mutantsW = (s.mutantsW ?? 0) + u.W;
    log(`${id} ${s.phase} ${s.attempt} usage: ${u.models.join(", ") || "no transcript"}, calls ${u.calls}+${u.agentCalls}, in ${k(u.input)}, out ${k(u.output)}, cache read ${k(u.cacheRead)}, cache write ${k(u.cacheWrite)}, W ${k(u.W)}, ctxMax ${k(u.ctxMax)}, prologue ${u.prologue}, cause ${s.cause ?? "first"}, minutes ${Math.round((Date.now() - Date.parse(s.since ?? "")) / 60_000)}`);
    log(`${id} ${s.phase} ${s.attempt} orchestrator: calls ${o.calls}, W ${k(o.W)}, ctxMax ${k(o.ctxMax)}`);
    const to = (phase, extra = {}) => { Object.assign(s, { phase, since: new Date().toISOString(), feedback: "This is the first try.", fresh: true, cause: "first" }, extra); saveState(s); return step(s); };
    const toReview = (extra) => to("review", reviewState(s, extra));
    const retry = (why, phase = s.phase, cause = "guard") => {
      if (road?.reviewOnly && phase !== "review") return block(s, why);
      // The mutation route and its guard retries have a limit of their own, so the item keeps its tries for the review (orchestrator 20, 2026-12-19).
      if (s.handBack?.cause === "mutants") {
        if ((s.mutantTries ?? 0) >= config.mutants.attempts) return block(s, `The mutation tests are not done after ${s.mutantTries} tries of the test agent.\n${why}`);
        s.mutantTries = (s.mutantTries ?? 0) + 1;
      } else if (s.attempt >= config.attempts) return block(s, `Not done after ${s.attempt} tries.\n${why}`);
      else s.attempt += 1;
      // A new try goes to the agent that did the work before, so its context stays warm.
      Object.assign(s, { fresh: false, phase, since: new Date().toISOString(), feedback: why, cause });
      saveState(s);
      return step(s);
    };
    // The check of the code: the guard, the test run, then the mutation tests of the crates that the item changes (owner, 2026-12-18).
    // A mutant that survives goes to the test agent. W is the sum of the steps of the test agent since the last mutation run.
    const checkCode = () => {
      const W = s.mutantsW ?? 0;
      delete s.mutantsW;
      let why = guard(s), cause = "guard";
      const started = Date.now();
      if (!why) { const g = gate(id, true); s.verification = g.proof; s.tally.bypasses += g.bypasses ?? 0; s.flaky = g.flaky ?? []; if (!g.ok) ({ why, cause = "guard" } = g); }
      const gateSeconds = Math.round((Date.now() - started) / 1000);
      // A re-implementation changes no test, so its test agent cannot add a test for a mutant: it gets no mutation tests.
      const m = why || road || rework(id) ? null : mutate(s, W);
      if (m?.inconclusive) return block(s, m.inconclusive);
      if (m?.failed) [why, cause] = [m.failed, "gate-suite"];
      if (why && rework(id) && cause !== "guard") return block(s, `A test fails, and this item must keep the behavior. The owner decides.\n${why}`);
      if (why) return retry(why, "write-code", cause);
      const timeouts = m?.timedOut.length ? ["These mutation results are inconclusive. The tests timed out.", ...m.timedOut.map((name) => `- ${name}`)] : [];
      if (m?.survived.length || m?.noUi.length || (m?.missing.length && m.timedOut.length)) {
        // The test agent adds tests and keeps each check of each locked test (CHECK-GUARD). Then the script checks the code again.
        s.checks = Object.fromEntries(Object.keys(s.lockText ? JSON.parse(s.lockText) : {}).filter((f) => has(f)).map((f) => [f, checks(read(f))]));
        s.handBack = { cause: "mutants" };
        if (!m.survived.length && !m.noUi.length) return retry(["The mutation run did not finish. The tests timed out for these mutants:",
          ...m.timedOut.map((n) => `- ${n}`), "The script has no result for these mutants:", ...m.missing.map((n) => `- ${n}`),
          "Check the tests that timed out. Do not change the code. The script runs both groups again after your step."].join("\n"), "change-locked-tests", "mutants");
        const grouped = (names) => {
          const selected = new Set(names);
          return m.groups.flatMap((group) => {
            const faults = group.names.filter((n) => selected.has(n));
            return [...(faults.length > 1 ? [`${group.file}, ${group.function || "same file"}:`] : []), ...faults.map((n) => `- ${n}`)];
          });
        };
        return retry(["ERROR: the mutation tests found changes that the crate tests miss. A mutant is one small change of the code.",
          ...timeouts,
          ...(m.survived.length ? ["The tests of its crate and the UI tests of the item pass with each of these mutants:", ...grouped(m.survived)] : []),
          ...(m.noUi.length ? ["The crate tests pass, but the script has no UI test result for these mutants:", ...grouped(m.noUi)] : []),
          `The change of each mutant is in harness/out/${id}/mutants.out/diff/ or, for several crates, harness/out/${id}/crates/<crate>/mutants.out/diff/. Also check the remainder/ and cargo/ folders there.`,
          "For each mutant, add a module test at the public API of its crate in `crates/<crate>/tests/` that fails with the mutant.",
          "If no input can show the change, because the mutant gives the same answer for each input, add a line for it to `exclude_re` in `.cargo/mutants.toml`, with a comment line above it that gives the reason. The review checks each reason.",
          "Do not change the code. Do not run cargo mutants: the script runs the mutation tests again after your step."].join("\n"), "change-locked-tests", "mutants");
      }
      if (m?.missing.length) return block(s, `The mutation tests still have no result for these mutants:\n${m.missing.join("\n")}`);
      return toReview({ gateSeconds, feedback: ["The build agent made the change.", flakyLine(s.flaky), ...timeouts,
        timeouts.length ? "A timeout gives no proof that a test catches a mutant. Check the cause and the evidence for each affected operation under blocker 3." : null,
        rework(id) ? "The item is a re-implementation: it keeps the behavior. Its write-tests step only added checks and tags, and its write-code step changed no test. Blocker 3 applies to the checks with its tag. A change of the behavior is a blocker." : null].filter(Boolean).join("\n") });
    };
    if (answer?.status === "needs_owner") return block(s, `The ${s.phase} agent stopped with "needs_owner".\n${answer.question ?? ""}`, answer);
    if (answer?.notes && s.phase !== "review") s.notes.push(answer.notes);
    if (s.phase === "write-code" && answer?.decisions?.length) {
      s.decisions = [...(s.decisions ?? []), ...answer.decisions];
      writeFileSync(join(out, id, "decisions.md"), `# The decisions of the build agent for ${id}\n\n${decisionLines(s.decisions)}\n`);
    }

    // The scout and the size-item step change no file.
    if (s.phase === "scout" || s.phase === "size-item") {
      const changed = changedFiles().filter((f) => !f.startsWith("harness/out/"));
      if (changed.length) return retry(`ERROR: you changed files outside harness/out/: ${changed.join(", ")}. Put them back as they were. Write only in harness/out/.`);
    }

    if (s.phase === "scout") {
      if (!existsSync(join(out, id, "scout.md"))) return retry(`ERROR: harness/out/${id}/scout.md does not exist. Write your report there.`);
      writeFileSync(join(out, id, "scout-head"), s.head ?? "");
      if (testOnly(id)) return to("write-tests", { attempt: 1 });
      return to(!itemOf(id)?.parent && !/\(one work item\)/.test(s.item.text) && !existsSync(join(out, id, "one-slice")) ? "size-item" : "write-tests", { attempt: 1 });
    }

    if (s.phase === "size-item") {
      const slices = (answer?.slices ?? []).slice(0, 8);
      if (slices.length > 1) {
        const names = slices.map((x) => x.name);
        const bad = names.filter((n, i) => !isName(n ?? "") || itemOf(n) || names.indexOf(n) !== i);
        if (bad.length) return retry(`ERROR: each slice needs a new, unique name in capitals with hyphens, for example OUT-USB-PRO. Not valid: ${bad.join(", ")}.`);
        plan.move(root, id, "open");
        plan.split(root, id, slices);
        slices.forEach((slice) => setSize(slice.name, slice.size));
        clearState();
        commit(id, `${id}: Split the item into ${slices.length} slices`, [...slices.map((x) => `- ${x.text}`), tokensLine(s.tally)].join("\n"));
        return { result: "split", id, slices: slices.length };
      }
      setSize(id, slices[0]?.size);
      writeFileSync(join(out, id, "one-slice"), "");
      return to("write-tests");
    }

    // A test item: the tests are the change. The gate runs on them, then the review checks them.
    if ((s.phase === "write-tests" || s.phase === "change-locked-tests") && testOnly(id)) {
      const checked = checkTests(s);
      return checked.why ? retry(checked.why, "write-tests", checked.cause) : toReview(checked);
    }

    if (s.phase === "write-tests") {
      // The test agent can give the proof of an item that no UI path reaches. The script writes it into task.md when the item is done.
      if (answer?.proof && !proofFor(id)) { s.proof = answer.proof; saveState(s); }
      const proof = proofFor(id), broken = guard(s), files = testFiles(id), test = proof ?? withFiles(config.itemTest, files);
      if (files.length && config.results) rmSync(join(root, config.results), { force: true });
      const red = files.length || proof ? watch(test, limits) : null, stop = red && stopped(red);
      if (stop) log(`${id} write-tests: the test run of the new tests ${stop.limit}, and the script stopped it: ${test}.${stop.tests.length ? ` These tests did not end: ${stop.tests.join("; ")}.` : ""}`);
      if (broken) return retry(broken);
      if (!files.length && !proof) return retry(`ERROR: no test in ${config.testDir} has the tag @${id}.`);
      if (red.ok && answer?.status !== "already_there" && !rework(id)) return retry(`ERROR: the test passes before the write-code step. It must fail first, for the reason that the feature is not there. If the feature is already there, answer with the status "already_there" and the proof.\n${tail(red.out, 30)}`);
      lockTests();
      // A re-implementation goes to write-code also when its test passes now: its tags can mark existing tests that prove the behavior.
      if (!red.ok || rework(id)) return to("write-code", { attempt: 1, files, lockText: read(locksPath) });
      // The feature is already there: the review checks the proof of the test agent, and a pass marks the item done with the test only.
      const started = Date.now(), g = gate(id, true);
      s.tally.bypasses += g.bypasses ?? 0;
      s.flaky = g.flaky ?? [];
      if (!g.ok) return to("write-code", { attempt: 1, files, lockText: read(locksPath), feedback: `The test agent says that the feature is already there, but the test run fails. Make it pass.\n${g.why}` });
      return toReview({ verification: g.proof, files, lockText: read(locksPath), gateSeconds: Math.round((Date.now() - started) / 1000),
        feedback: `${flakyLine(s.flaky) ? `${flakyLine(s.flaky)}\n` : ""}The test agent says that the feature is already there: the test of the item passed before any write-code step, so the change has only the test. Its proof: ${answer.notes ?? "none"}\nCheck with blockers 1 and 3 that the operator can use each part of the item in the real UI, and that the test proves each clause. If a part is not built or not proved, the verdict is "fail".` });
    }

    if (s.phase === "change-locked-tests") {
      const broken = guard(s);
      if (broken) return retry(broken);
      // After a "test_wrong" answer, each check of each locked test stays (CHECK-GUARD).
      const lost = Object.entries(s.checks ?? {}).filter(([f]) => !allowsChange(s.item.text, f)).flatMap(([f, before]) => lostChecks(before, has(f) ? checks(read(f)) : []).map((c) => `- ${f}: ${c}`));
      if (lost.length) return retry(`ERROR: you changed or removed these checks of locked tests:\n${lost.join("\n")}\nPut them back as they were. Change only locators and helpers. If a check or an expected value must change, answer with the status "needs_owner".`);
      delete s.checks;
      lockTests();
      // After a blocker of the review or a "test_wrong" answer, the work goes back to the warm build agent.
      const back = s.handBack, feedback = back?.feedback ?? "The test agent changed the locked tests, as the owner allowed. Finish the item. The test run must pass.";
      delete s.handBack;
      // After the mutants that survived, the test agent changed only tests: the script checks the code again, with no build agent.
      if (back?.cause === "mutants") { Object.assign(s, { lockText: read(locksPath), files: testFiles(id) }); return checkCode(); }
      return to("write-code", { attempt: back ? s.attempt : 1, fresh: !back, files: testFiles(id), lockText: read(locksPath), feedback, cause: back?.cause ?? "owner" });
    }

    // The build agent says that a locked test is wrong: the test agent changes its locators and helpers once for each item, then the warm build agent continues.
    if (s.phase === "write-code" && answer?.status === "test_wrong") {
      const tests = (answer.tests ?? []).join(", ") || "none", reason = answer.reason ?? "none";
      if (rework(id) || s.routed) return block(s, `The build agent says that a locked test is wrong${rework(id) ? ", and this item changes no test" : " again, after the test agent changed it once"}. The owner decides.\nTests: ${tests}\nReason: ${reason}`, answer);
      s.routed = true;
      s.checks = Object.fromEntries(Object.keys(s.lockText ? JSON.parse(s.lockText) : {}).filter((f) => has(f)).map((f) => [f, checks(read(f))]));
      s.handBack = { cause: "test_wrong", feedback: `The test agent changed the locators and helpers of the locked tests that you named: ${tests}. Finish the item. The test run must pass.` };
      return to("change-locked-tests", { files: answer.tests ?? [], cause: "test_wrong",
        feedback: `The build agent says that these locked tests are wrong: ${tests}.\nIts reason: ${reason}\nChange only locators and helpers, and keep each check, as DECISIONS.md allows. If a check or an expected value must change, answer with the status "needs_owner".` });
    }

    if (s.phase === "write-code") return checkCode();

    if (s.phase === "review") {
      if (tree() !== s.treeAtReview) return retry("ERROR: the review agent changed files. Look at `git status` and make the tree correct again.", "write-code");
      if (!answer) {
        if (s.reviews + 1 >= config.attempts) return block(s, "The review agent gave no verdict.");
        return to("review", { reviews: s.reviews + 1, feedback: s.feedback });
      }
      if (answer.verdict !== "pass") {
        // A blocker in a test or in the exclude list of the mutation tests goes to the test agent, because the build agent cannot change them.
        const blockers = (answer.findings ?? []).filter((f) => f.severity === "blocker");
        const list = (fs) => fs.map((f) => `- ${f.file ?? ""}: ${f.text}`).join("\n");
        if (testOnly(id)) return retry(`The review found blockers. Repair each one.\n${list(blockers)}`, "write-tests", "review");
        const inTest = blockers.filter((f) => TESTS.test(f.file ?? "") || (f.file ?? "").startsWith(".cargo/mutants.toml")), rest = blockers.filter((f) => !inTest.includes(f));
        if (!inTest.length) return retry(`The review found blockers. Repair each one.\n${list(blockers)}`, "write-code", "review");
        if (rework(id)) return block(s, `The review found blockers in a test, and this item changes no test. The owner decides.\n${list(inTest)}`);
        s.handBack = { cause: "review", feedback: rest.length ? `The test agent repaired the blockers of the review in the test. The review also found these blockers. Repair each one.\n${list(rest)}` : "The test agent repaired the blockers of the review in the test. Make the test run pass with the changed test." };
        return retry(`The review found blockers in the test. Repair each one, and keep each check of the test.\n${list(inTest)}`, "change-locked-tests", "review");
      }
      if (itemOf(id)) plan.finish(root, id);
      const done = itemOf(id);
      if (s.proof && done && !proofOf(done)) writeFileSync(join(root, done.dir, "task.md"), `${readFileSync(join(root, done.dir, "task.md"), "utf8").trimEnd()}\nProof: \`${s.proof}\`\n`);
      clearState();
      const short = commit(id, `${id}: ${s.item.text.split(/(?<=[.:]) /)[0].replace(/[.:]$/, "")}`.slice(0, 100),
        [`${s.verification?.scope === "focused" ? "Focused" : "Full"} test run: pass in ${s.gateSeconds} s.`, s.files.length ? `Tests: ${s.files.join(", ")}.` : null, `Tries: ${s.attempt}.`,
          s.before ? `Blocks: ${s.before.blocks}. Tries before the blocks: ${s.before.tries}.` : null, flakyLine(s.flaky), tokensLine(s.tally), ...s.notes].filter(Boolean).join("\n"), s.verification);
      return { result: "done", id, commit: short };
    }

    // repair-gate
    const g = gate(null);
    s.tally.bypasses += g.bypasses ?? 0;
    if (!g.ok) return retry(g.why, s.phase, g.cause ?? "guard");
    clearState();
    if (dirty()) commit("REPAIR", "Repair the full test run", `The full test run failed on a clean tree.\n${tokensLine(s.tally)}`, g.proof);
    else markGatePass(g.proof);
    return { result: "repaired" };
  }

  /** Headless: one `claude -p` call does the step. Its answer goes into the answer file. */
  function agent(st) {
    const s = loadState();
    const args = ["-p", read(st.prompt), "--output-format", "json", "--json-schema", read(`harness/schemas/${SCHEMA[st.phase]}.json`),
      "--permission-mode", "bypassPermissions", "--model", st.model, "--effort", st.effort, "--max-budget-usd", String(config.budgetUsd[st.phase])];
    const session = s.sessions?.[st.phase];
    if (!st.fresh && session) args.push("--resume", session);
    const [bin, ...pre] = (process.env.HARNESS_AGENT ?? "claude").split(" ");
    const r = spawnSync(bin, [...pre, ...args], { cwd: root, encoding: "utf8", timeout: config.timeoutMinutes[st.phase] * 60_000, maxBuffer: 256 * 1024 * 1024,
      env: { ...process.env, HARNESS_ROLE: st.phase, HARNESS_ITEM: st.id, HARNESS_ROOT: root, HARNESS_MAY_CHANGE_GATE: config.mayChangeGate.includes(parentOf(st.id)) ? "1" : "" } });
    writeFileSync(join(out, st.id, `${st.phase}-${st.attempt}-run.json`), r.stdout ?? "");
    const parse = (text) => { try { return JSON.parse(text); } catch { return null; } };
    const parsed = parse(r.stdout);
    const last = Array.isArray(parsed) ? parsed.at(-1) : parsed;
    const answer = last?.structured_output ?? parse(/\{[\s\S]*\}/.exec(last?.result ?? "")?.[0] ?? "null");
    if (answer) write(st.answer, JSON.stringify(answer));
    const now = loadState();
    if (now && last?.session_id) { now.sessions = { ...now.sessions, [st.phase]: last.session_id }; saveState(now); }
    log(`${st.id} ${st.phase} (${st.model}, ${st.effort}): ${(last?.total_cost_usd ?? 0).toFixed(2)} USD`);
    return last?.total_cost_usd ?? 0;
  }

  /** Count an action that the script does in place of a model call. */
  function bypass(action, replaced = "1 orchestrator wake") {
    const s = loadState();
    if (s?.tally) { s.tally.bypasses += 1; saveState(s); }
    log(`BYPASS ${s ? `${s.item.id} ${s.phase} ${s.attempt}` : "run"}: ${action}; replaced ${replaced}`);
  }

  const session = config.tuiosSession ?? "bossylights";
  /** One process pane per step. Save its id until close-window succeeds, even if the wait times out. */
  function freehand({ id, phase, prompt, answer, model, effort, fresh, text }, s) {
    const [bin, ...pre] = tuiosCommand, file = join(root, answer), result = join(out, `freehand-${phase}.json`);
    const run = (...args) => spawnSync(bin, [...pre, ...args], { cwd: root, encoding: "utf8" });
    const response = (r) => { try { return JSON.parse(r.stdout); } catch { return null; } };
    const remember = () => {
      const info = json(result, null);
      if (info?.session && !(s.freehandSessions ??= []).includes(info.session)) s.freehandSessions.push(info.session);
      return info;
    };
    if (s.freehand?.answer && sha(JSON.stringify(json(file, null))) === s.freehand.answer) return null;
    let w = s.freehand?.pane;
    if (w) {
      const listed = run("list-windows", "-s", session, "--json"), list = response(listed);
      const ids = Array.isArray(list?.windows) && list.windows.map((p) => p?.window_id ?? p?.id);
      if (listed.status !== 0 || list?.error || list?.success === false || !ids || !ids.every((x) => typeof x === "string" && x)) return `Cannot verify Freehand pane ${w}. Do not start another worker.`;
      if (!ids.includes(w)) {
        remember();
        rmSync(file, { force: true });
        delete s.freehand;
        saveState(s);
        w = null;
      }
    }
    if (FREEHAND === undefined) {
      if (w) return `Freehand pane ${w} still exists. Do not start another worker.`;
      if (s.freehand) return "The verified Freehand answer changed. Run Freehand again.";
      return undefined; // The old pane is gone. The configured worker can start.
    }
    if (!w) {
      const last = json(result, null), limit = phase === "scout" ? config.scoutContext : config.workerContext;
      const resume = !fresh && last?.model === model && (phase === "scout" || last.id === id) && last.context <= (limit ?? Infinity) ? last.session : null;
      const scratch = `harness/out/${id}/${phase}`;
      if (phase !== "review" && phase !== "size-item") mkdirSync(join(root, scratch), { recursive: true });
      const job = { id, phase, prompt, answer, model, effort, resume, result, scratch, live: !!config.freehandLive, lead: LEAD, tuios: [bin, ...pre], testDir: config.testDir,
        gate: config.mayChangeGate.includes(parentOf(id)), gateScripts: config.gateScripts ?? [], tooling: isTestItem({ text }) ? toolingOf({ text }) : [] };
      rmSync(file, { force: true });
      rmSync(result, { force: true });
      const uv = spawnSync("uv", ["tool", "dir"], { encoding: "utf8" });
      if (uv.status !== 0 || !uv.stdout.trim()) return "Freehand does not start: uv tool dir failed";
      const start = run("new-window", "-s", session, `freehand-${phase}`, "--cwd", root, "--grants", "read,write", "--no-focus", "--keep-open", "--print-id", "--",
        join(uv.stdout.trim(), "freehand-ai/bin/python"), "-I", "harness/freehand-worker.py", JSON.stringify(job));
      w = start.stdout?.trim();
      if (start.status !== 0 || !/^[\w-]+$/.test(w ?? "")) return `Freehand ${phase} does not start: ${start.stderr?.trim().split("\n")[0] || "no pane id"}`;
      s.freehand = { pane: w };
      saveState(s);
      log(`${id} ${phase}: Freehand pane ${w}, ${model}, ${effort}`);
    }
    const minimized = !config.freehandLive && run("set-window", "-s", session, "-w", w, "--minimize", "--json");
    const wait = (!minimized || (minimized.status === 0 && !response(minimized)?.error)) && run("wait-for", "window-exit", "-s", session, "-w", w, "--timeout", String(config.timeoutMinutes[phase] * 60_000), "--json");
    const closed = run("close-window", "-s", session, w, "--json"), ack = response(closed);
    if (closed.status !== 0 || !ack || ack.error || ack.success === false) return `Cannot close Freehand pane ${w}. Do not start another worker.`;
    const exit = wait && response(wait), info = remember(), value = json(file, null);
    if (info?.session) log(`${id} ${phase}: Freehand session ${basename(info.session)}, ${info.status}, context ${info.context}`);
    const why = !wait ? `Cannot minimize Freehand pane ${w}` : wait.status !== 0 || exit?.error ? `Freehand pane ${w}: wait failed or timed out` :
      exit?.exit_code !== 0 ? `Freehand ${phase}: ${info?.status ?? "worker failed"}, exit ${exit?.exit_code ?? "unknown"}` :
      !matches(value, JSON.parse(read(`harness/schemas/${SCHEMA[phase]}.json`))) ? `Freehand ${phase}: missing or invalid answer in ${answer}` :
      !scopedProofs(value) ? `Freehand ${phase}: a proof must be cargo test -p <crate> --test <name>` : null;
    if (why) { delete s.freehand; rmSync(file, { force: true }); }
    else s.freehand = { answer: sha(JSON.stringify(value)) };
    saveState(s);
    return why;
  }

  /** TUIOS panes: a worker pane does the step. It gives null when the answer file is there, or the reason to wake the orchestrator. */
  function pane(st) {
    const role = st.worker.toLowerCase(), name = road ? `${road.branch}-${role}` : role, [bin, ...pre] = tuiosCommand;
    const tuios = (...args) => { const r = spawnSync(bin, [...pre, ...args], { cwd: root, encoding: "utf8" }); try { return JSON.parse(r.stdout); } catch { return { error: `${r.stdout ?? ""}${r.stderr ?? ""}`.trim() || "no output" }; } };
    // A worker can rename its pane (the start hook of tuios asks for a name), so the script keeps the id of each pane that it starts and finds the pane by that id.
    const ids = join(out, "panes.json"), kept = json(ids, {})[role];
    // A road never looks up a pane by name. Its first action without an id must be a launch.
    const roadId = (id) => typeof id === "string" && /^[\w-]+$/.test(id) && id !== name && id !== role;
    let w = road ? (roadId(kept) ? kept : null) : kept && !tuios("get-agent-state", "-s", session, "-w", kept, "--json").error ? kept : name;
    const state = () => w ? tuios("get-agent-state", "-s", session, "-w", w, "--json") : { error: "no pane id" };
    const type = (text) => { tuios("send-text", "-s", session, "-w", w, text); tuios("send-keys", "-s", session, "-w", w, "enter"); };
    const minimize = () => { if (!w) return; const r = tuios("set-window", "-s", session, "-w", w, "--minimize", "--json"); if (r.error) log(`the pane ${name} stays visible: set-window --minimize gives an error: ${r.error}`); };
    // A start that tuios refuses gives its reason in the log and in the wake reason.
    let refused = null;
    const startPane = (...args) => {
      const r = spawnSync(bin, [...pre, "start-agent", ...args], { cwd: root, encoding: "utf8" }), id = (r.stdout ?? "").trim();
      if (road && (r.status !== 0 || !roadId(id))) w = null;
      else if (/^\S+$/.test(id)) { w = id; writeFileSync(ids, `${JSON.stringify({ ...json(ids, {}), [role]: id })}\n`); }
      if (r.status !== 0 || !w) { const why = `${r.stderr ?? ""}${r.stdout ?? ""}`.trim() || "no pane id"; refused = why.split("\n")[0]; log(`the pane ${name} does not start: ${why}`); }
    };
    const asks = () => `needs_input in the pane ${name}: ${JSON.stringify(tuios("peek-prompt", "-s", session, "-w", w, "--json"))}`;
    const missing = (pattern) => (tuios("wait-for", "window-output", "-s", session, "-w", w, "--pattern", pattern, "--timeout", "15000", "--json").error ? `no "${pattern}" in 15 s` : null);
    const model = MODEL_IDS[st.model] ?? st.model;
    const job = `${assignment(st.id, st.phase)}\nRead the file \`${st.prompt}\` and do the job that it gives. Write your answer to \`${st.answer}\`. Then stop.`;
    const brief = "The Bossylights harness handles checks and commits. Do not make a branch or a worktree. Follow `AGENTS.md` and your brief.";
    const startClaude = () => startPane("claude", "-s", session, "--name", name, "--cwd", root, "--env", `HARNESS_ROLE=${st.phase}`, "--model", model, "--effort", st.effort,
      "--permission-mode", "auto", "--prompt", `${brief}\nDo not rename your pane or the session.\n${job}`, "--print-id");
    const startFresh = (cause) => {
      if (!state().error) tuios("close-window", "-s", session, w);
      startClaude();
      minimize();
      bypass(`start the pane ${name} fresh (cause: ${cause})`);
    };
    // A worker that answered, or that works on the job, keeps its pane: an orchestrator can start build-plan again at any time.
    if (existsSync(join(root, st.answer))) { bypass(`the answer of the pane ${name} is there already: check it`, "1 job done twice"); return null; }
    if (state().state === "working") bypass(`the pane ${name} works on the job already: wait for its answer`, "1 job typed twice");
    else if (st.phase === "scout") {
      // The scout pane stays from item to item. A Claude scout gets a new pane when its context passes scoutContext (DECISIONS.md: about 300k): it keeps its notes in harness/out/scout/NOTES.md.
      // A pane of the other CLI (for example a Copilot pane after the scout moved to Claude) closes too.
      const now = state(), other = !now.error && (now.harness_id === "copilot") !== inCopilot(model);
      const full = !inCopilot(model) && (now.meta?.context_tokens ?? 0) > (config.scoutContext ?? Infinity);
      if (other || full) { tuios("close-window", "-s", session, w); bypass(`close the pane ${name}: ${other ? `it runs ${now.harness_id}, and the scout runs ${model}` : `its context passed ${k(config.scoutContext)} tokens`}`); }
      if (state().error && !inCopilot(model)) { startClaude(); minimize(); bypass("start the scout pane"); }
      else if (state().error) {
        startPane("copilot", "-s", session, "--name", name, "--cwd", root, "--print-id", "--", "--model", model, "--reasoning-effort", st.effort, "--context", "long_context",
          "--allow-all-tools", "--allow-all-paths", "--deny-tool", "shell(git:*)", "--deny-tool", "task", "-i", `${brief}\n${job}`);
        minimize();
        bypass("start the scout pane");
      } else { type(job); bypass("type the prompt into the scout pane"); }
    } else if (st.fresh) startFresh("the step is fresh");
    else if (state().error) startFresh("tuios get-agent-state gives an error");
    else if ((state().meta?.context_tokens ?? 0) > (config.workerContext ?? Infinity)) startFresh(`its context passed ${k(config.workerContext)} tokens`);
    else {
      type(`/model ${model}`);
      const ask = missing("Switch model\\?|Set model to") ? {} : tuios("peek-prompt", "-s", session, "-w", w, "--json");
      if (ask.lines?.join("\n").includes("Switch model?")) tuios("respond", "-s", session, "-w", w, "--prompt-id", ask.prompt_id, "choose", "1", "--json");
      const cold = missing("Set model to") ?? (type(`/effort ${st.effort}`), missing(`Set effort level to ${st.effort}`));
      if (!cold) { type(`Read \`${st.prompt}\` again. It has feedback on your last try. Repair the work, write your answer file, then stop.`); bypass(`type the repair text into the warm pane ${name}`); }
      else startFresh(cold);
    }
    if (state().error) return `the pane ${name} does not start${refused ? `: ${refused}` : ""}`;
    const limit = config.timeoutMinutes[st.phase], end = Date.now() + limit * 60_000, answer = join(root, st.answer);
    const toWork = (ms) => tuios("wait-for", "agent-state", "-s", session, "-w", w, "--until", "working", "--timeout", String(Math.max(1, ms)), "--json");
    const stopped = () => log(`${st.id} ${st.phase} ${st.attempt}: stop with no answer: ${stopReason(transcripts(), st.prompt, loadState()?.since ?? "")}`);
    let nudged = false;
    toWork(120_000);
    for (;;) {
      const left = end - Date.now();
      // At the limit, a pane that still works did not stop: run.log and the wake reason say so.
      if (left <= 0) {
        const works = state().state === "working";
        if (works) log(`${st.id} ${st.phase} ${st.attempt}: no answer after ${limit} minutes, and the pane ${name} still works`); else stopped();
        return `no answer from the pane ${name} after ${limit} minutes${works ? ", and the pane still works" : ""}`;
      }
      // The wait looks at the pane each few minutes: a program in the pane that shows an error (for example a provider that refuses the request) wakes the orchestrator.
      const waited = tuios("wait-for", "agent-state", "-s", session, "-w", w, "--until", "idle,done,needs_input", "--timeout", String(Math.min(left, 5 * 60_000)), "--json");
      const now = state();
      // A worker that wrote its answer and ended: the answer counts, the pane does not need to stay.
      if (now.error) { if (!existsSync(answer)) return `the pane ${name} is gone`; bypass(`run check-answer after the answer of the pane ${name}, which ended`); return null; }
      if (waited.error) {
        if (!(now.program_status ?? []).some((p) => p.state === "error")) continue;
        const screen = tuios("capture-pane", "-s", session, "-w", w, "--lines", "20");
        return `the pane ${name} shows an error: ${(screen.error ?? "").split("\n").map((l) => l.replace(/[│┃╭╮╰╯─]/g, "").trim()).filter(Boolean).join(" ").slice(0, 600)}`;
      }
      if (now.state === "needs_input") return asks();
      if (existsSync(answer)) {
        if (json(answer, null) === null) return `the answer file ${st.answer} is not valid JSON`;
        bypass(`run check-answer after the answer of the pane ${name}`);
        return null;
      }
      // The worker can wait for its own agents. A stop is 15 minutes with no work and no answer: the first stop gets one nudge, the second wakes the orchestrator.
      if (!toWork(Math.min(15 * 60_000, end - Date.now())).error || existsSync(answer) || Date.now() >= end) continue;
      if (state().state === "needs_input") return asks();
      stopped();
      if (nudged) return `the pane ${name} stopped again with no answer after the nudge`;
      type(`Your turn ended before you wrote your answer. Continue the job of \`${st.prompt}\`, write the answer file that it names, then stop. Do the actions with tool calls. Do not end your turn until the answer file exists.`);
      nudged = true;
      bypass(`type the nudge into the pane ${name}`);
      toWork(120_000);
    }
  }

  function abort() {
    restoreMutants();
    const s = loadState();
    if (!s) return { result: "no step is active" };
    restorePlan();
    if (dirty()) {
      // The steps mark new files with `git add -N`, and `git stash` refuses such an entry.
      git("reset -q");
      const r = git(`stash push -u -m "harness: ${s.item.id} stashed"`);
      if (!r.ok) throw new Error(`The stash of the work of ${s.item.id} failed:\n${tail(r.out, 20)}`);
    }
    clearState();
    return { result: "stashed", id: s.item.id };
  }

  /** The harness does the items of the other session from now on. */
  function take() {
    writeFileSync(join(out, "taken"), "");
    return { result: "taken" };
  }

  function retryFromZero(id) {
    const p = progress();
    saveProgress({ ...p, blocked: p.blocked.filter((b) => b !== id) });
    return { result: "unblocked", id };
  }

  /** The blocked work comes back. change-locked-tests: the owner allows a change in a locked test, and the test agent changes the tests.
   * repair-code: a new write-code step repairs the work, with the reason of the block as its feedback. */
  function changeLockedTests(id, phase = "change-locked-tests") {
    if (loadState()) return { error: "A step is active. Finish it, or run stash-active-step." };
    if (!progress().blocked.includes(id)) return { error: `${id} is not blocked.` };
    if (phase === "change-locked-tests" && rework(id)) return { error: `${id} is a re-implementation. It changes no test, so change-locked-tests is refused.` };
    reconcile();
    const stash = git("stash list").out.split("\n").find((line) => line.endsWith(`harness: ${id} blocked`))?.split(":")[0];
    // Old work that does not apply on HEAD stays in the stash, and the step starts from HEAD with the reason of the block.
    const clean = !dirty();
    let lost = null;
    if (stash && !git(`stash pop -q "${stash}"`).ok) {
      if (!clean) return { error: `The blocked work of ${id} does not apply on HEAD. It stays in the stash.` };
      // A pop that fails can leave the new files of the stash in the tree. The tree was clean, so each file that git does not track or ignore comes from the stash.
      git("reset -q --hard HEAD");
      git("clean -fdq");
      lost = `The work of the blocked try does not apply on HEAD any more. It stays in \`git stash\` as "harness: ${id} blocked". Start from HEAD.`;
      log(`${id}: the blocked work does not apply on HEAD; the step starts from HEAD`);
    }
    retryFromZero(id);
    const item = itemOf(id) ?? { text: "The full test run fails on a clean tree." }, base = start();
    const { tries, blocks, ...tally } = json(join(out, id, "tally.json"), {});
    const kept = blocks ? { tally: { ...base.tally, ...tally }, before: { tries, blocks } } : {};
    const s = { ...base, ...kept, item: { id, text: item.text }, phase, files: phase === "change-locked-tests" ? specs("") : testFiles(id), feedback: [readFileSync(join(out, id, "BLOCKED.md"), "utf8"), lost].filter(Boolean).join("\n"), cause: phase === "change-locked-tests" ? "owner" : "block" };
    saveState(s);
    log(`${id} ${phase === "change-locked-tests" ? "CHANGE-LOCKED-TESTS" : "REPAIR-CODE"}`);
    return step(s);
  }

  /** A short status for the owner in harness/out/REPORT.txt. Each line is a fixed sentence, so no model writes it.
   * harness/out/report.json keeps the time and the commit of the last report. */
  function report() {
    const last = json(join(out, "report.json"), null), now = stamp(), s = loadState();
    const commits = git(last ? `log --format=%h%x09%s%x09%b%x00 ${last.head}..HEAD` : "log --format=%h%x09%s%x09%b%x00 --since=24.hours").out.split("\0").map((c) => c.trim()).filter(Boolean).map((c) => c.split("\t"));
    const w = (body) => { const m = /^Tokens: W ([\d.]+)([kM])/m.exec(body ?? ""); return m ? Number(m[1]) * (m[2] === "M" ? 1e6 : 1e3) : 0; };
    const W = commits.reduce((n, c) => n + w(c[2]), s?.tally ? s.tally.workers + s.tally.scout + s.tally.orchestrator : 0);
    const questions = existsSync(join(out, "QUESTIONS.md")) ? readFileSync(join(out, "QUESTIONS.md"), "utf8") : "";
    const entry = (id) => questions.split(/^(?=## )/m).filter((e) => e.startsWith(`## ${id} (blocked`)).at(-1) ?? "";
    const field = (text, name) => new RegExp(`^- ${name}: (.*)$`, "m").exec(text)?.[1] ?? "none";
    const blocked = progress().blocked, flaky = json(join(out, "flaky.json"), []).filter((f) => !last || f.at >= last.at), suite = json(join(out, "suite.json"), null);
    const count = (n, word) => `${n || "no"} ${word}${n === 1 ? "" : "s"}`;
    const lines = [`This report is from ${now}.`,
      s ? `The item ${s.item.id} is in the step ${s.phase}, try ${s.attempt}.` : "No step is active.",
      last ? `The log has ${count(commits.length, "commit")} since the last report.` : `This is the first report. The log has ${count(commits.length, "commit")} in the last 24 hours.`,
      ...commits.map((c) => `- ${c[0]} ${c[1]}`),
      `The harness has ${count(blocked.length, "blocked item")}.`,
      ...blocked.map((id) => `- ${id}. Question: ${field(entry(id), "Question")} Recommendation: ${field(entry(id), "Recommendation")}`),
      `The W of these commits and of the active step is ${mega(W)}.`,
      `The ${config.daily ? "test run" : "full test run"} found ${count(flaky.length, "flaky test")} since the last report.`,
      ...flaky.map((f) => `- ${f.test} (item ${f.item})`),
      suite ? `The last suite started at ${suite.at}. It took ${suite.seconds} s${suite.before ? ` (the run before: ${suite.before} s)` : ""} and it ${suite.ok ? "passed" : "failed"}.${suite.load ? ` ${LOAD} was ${suite.load.start} at its start and ${suite.load.end} at its end.` : ""}` : "No suite ran yet."];
    writeFileSync(join(out, "REPORT.txt"), `${lines.join("\n")}\n`);
    writeFileSync(join(out, "report.json"), `${JSON.stringify({ at: now, head: git("rev-parse HEAD").out.trim() })}\n`);
    return { result: "report", path: "harness/out/REPORT.txt" };
  }

  return { reviewFixtures, mutate, testGuard, windowAt, config, out, read, gate, docsGate, gatePassed, markGatePass, verification, dirty, next, done, agent, pane, freehand, bypass, abort, retryFromZero, changeLockedTests, take, report, loadState, progress, log };
}

// ---------- the command line

/** True when the process exists. EPERM: it exists, and it belongs to a different user. */
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };

// Select once for the CLI and its children. Share compiled artifacts, not Cargo target directories.
function compilerCache(env) {
  if ("RUSTC_WRAPPER" in env || "CARGO_BUILD_RUSTC_WRAPPER" in env) return;
  for (const dir of (env.PATH ?? "").split(delimiter)) {
    if (!dir) continue;
    const base = isAbsolute(dir) ? dir : process.cwd() + sep + dir;
    const file = base + (base.endsWith(sep) ? "" : sep) + "sccache";
    try {
      if (!statSync(file, { throwIfNoEntry: false })?.isFile()) continue;
      accessSync(file, constants.X_OK);
    } catch { continue; }
    env.RUSTC_WRAPPER = file;
    env.SCCACHE_ALLOW_INCREMENTAL ??= "1";
    return;
  }
}

function main(argv) {
  compilerCache(process.env);
  const root = resolve(process.env.HARNESS_ROOT_DIR ?? join(HERE, ".."));
  const h = makeHarness(root);
  const command = argv[0] && !argv[0].startsWith("--") ? argv[0] : "build-plan";
  const want = argv.includes("--item") ? argv[argv.indexOf("--item") + 1] : null;
  const print = (value) => { console.log(JSON.stringify(value, null, 2)); return value; };
  if (command === "wait") return waitForProgress(h, argv);

  const lock = join(h.out, "run.lock");
  if (command === "roads") {
    if (road || !h.config.roads?.enabled || h.loadState() || existsSync(join(h.out, "mutants-guard.json")) || !acquire()) {
      console.error("Enable roads on an idle main checkout before dispatch."); return 2;
    }
    return import("./roads.mjs").then(({ runRoads }) => runRoads(root, h, argv.slice(1), nextItem, makeHarness))
      .finally(() => { if (readFileSync(lock, "utf8") === String(process.pid)) rmSync(lock); });
  }
  if (!road && ["start-next-item", "build-plan", "do-step", "check-answer"].includes(command)
    && existsSync(join(root, ".git")) && !statSync(join(root, ".git")).isDirectory()) {
    console.error("Only the scheduler can run a road worker."); return 2;
  }
  function acquire() {
    if (existsSync(lock)) {
      const pid = Number(readFileSync(lock, "utf8"));
      if (alive(pid)) { console.error(`A run is active: ${lock} names the process ${pid}.`); return false; }
      rmSync(lock);
      h.log(`run.lock removed: its process ${pid} is not alive`);
    }
    writeFileSync(lock, String(process.pid), { flag: "wx" });
    return true;
  }
  const wakePath = join(h.out, "wake.json");
  const writeWake = (receipt, why) => { writeFileSync(wakePath, `${JSON.stringify({ at: stamp(), why, receipt }, null, 2)}\n`); return 4; };
  if (FREEHAND !== undefined && ["build-plan", "do-step"].includes(command)) {
    const why = !argv.includes("--panes") ? "For Freehand use build-plan --panes tuios or do-step --panes." :
      !/^[\w.-]+$/.test(FREEHAND) ? "Set HARNESS_FREEHAND_MODEL to an OpenAI model." : !/^[\w-]+$/.test(LEAD ?? "") ? "Set HARNESS_ORCHESTRATOR to the full id of your TUIOS pane." : null;
    if (why) return writeWake(print({ why }), why);
  }
  if (command === "start-next-item") return print(h.next(want)).stop ? 3 : 0;
  if (command === "check-answer") return print(h.done()).error ? 2 : 0;
  // One worker for the active step: in a TUIOS pane (--panes) or as a headless call. build-plan runs it in a new process, so a change of the harness counts from the next step.
  if (command === "do-step") {
    const r = h.next(), s = h.loadState();
    if (FREEHAND !== undefined || s?.freehand) {
      const why = r.phase ? h.freehand(r, s) : "no step is active";
      if (why !== undefined) { print({ why }); return why ? writeWake(r, why) : 0; }
    }
    print(!r.phase ? { why: "no step is active" } : argv.includes("--panes") ? { why: h.pane(r) } : { cost: h.agent(r) });
    return 0;
  }
  if (command === "stash-active-step") { print(h.abort()); return 0; }
  if (command === "do-external-items") { print(h.take()); return 0; }
  if (command === "retry-from-zero") { print(h.retryFromZero(argv[1])); return 0; }
  if (command === "change-locked-tests" || command === "repair-code") return print(h.changeLockedTests(argv[1], command === "change-locked-tests" ? "change-locked-tests" : "write-code")).error ? 2 : 0;
  if (command === "gate") {
    const integrate = road && process.env.HARNESS_INTEGRATION;
    const force = argv.includes("--full") || integrate, clean = !h.dirty(), scope = clean && h.gatePassed();
    if (integrate && (!clean || integrate !== want || integrate !== road.item || !Array.isArray(road.changes))) return 2;
    // The script's own push has an exact receipt and starts no work, even while build-plan owns the lock.
    if (!force && scope) { console.log(`The ${scope} test run passed on this tree already.`); return 0; }
    if (h.loadState() || existsSync(join(h.out, "mutants-guard.json")) || !acquire()) {
      console.error("A step or a test run is active. Wait for it to end."); return 2;
    }
    try {
      if (clean) rmSync(h.verification, { force: true });
      const g = integrate ? h.gate(want, true, true) : (!force && !want && clean && h.docsGate()) || h.gate(want);
      if (g.ok && clean) h.markGatePass(g.proof);
      console.log(g.ok ? (g.docs ? "The push changes only the docs and the harness. Their tests pass." : "The full test run passes.") : g.why);
      return g.ok ? 0 : 1;
    } finally { rmSync(lock, { force: true }); }
  }
  if (command === "road-checks") return import("./road-checks.mjs").then(({ roadChecks }) => roadChecks(root, h, argv.slice(1), makeHarness));
  if (command === "report") { print(h.report()); return 0; }
  if (command === "scout-eval") { console.log(scoutEval(existsSync(join(h.out, "run.log")) ? readFileSync(join(h.out, "run.log"), "utf8") : "")); return 0; }
  if (command === "plan-index") { console.log(plan.index(root)); return 0; }
  if (command === "status") {
    const s = h.loadState();
    print({ active: s ? { id: s.item.id, phase: s.phase, attempt: s.attempt } : null, next: nextItem(plan.items(root), h.config, h.progress().blocked), blocked: h.progress().blocked });
    return 0;
  }
  if (command !== "build-plan") { console.error(`Unknown command: ${command}`); return 2; }

  if (!acquire()) return 2;
  const display = { run: `${Date.now()}-${process.pid}`, out: h.out, session: h.config.tuiosSession ?? "bossylights" };
  let item = want, code = 1;
  // With --panes tuios, workers in TUIOS panes do the steps. Each receipt that the script cannot carry wakes the orchestrator:
  // it goes to harness/out/wake.json, and the run ends with exit code 4.
  const panes = argv.includes("--panes");
  let stop = null, total = 0, waited = 0, wake = null;
  const wakeOn = (receipt, why) => { wake = { why, receipt }; stop = `wake: ${why}`; };
  // Each step runs in a new process of this script: a change of the harness on disk counts from the next step, with no restart of build-plan.
  const call = (...args) => {
    const env = args[0] === "check-answer" ? { ...process.env, HARNESS_EVENT_RUN: display.run } : process.env;
    const c = spawnSync(process.execPath, [fileURLToPath(import.meta.url), ...args], { cwd: root, env, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], maxBuffer: 64 * 1024 * 1024 });
    try { return JSON.parse(c.stdout); } catch { return { error: `node harness/run.mjs ${args.join(" ")} gave no JSON (exit code ${c.status}): ${c.stdout.trim().slice(0, 500)}` }; }
  };
  try {
    rmSync(wakePath, { force: true });
    publish(display, { type: "start", item }, "Starting the plan");
    while (!stop) {
      let r = call("start-next-item", ...(want ? ["--item", want] : []));
      if (r.error) { stop = r.error; if (panes) wakeOn(r, r.error); break; }
      if (r.stop) { if (panes) wakeOn(r, `stop: ${r.stop}`); else stop = r.stop; break; }
      if (r.wait) {
        if (panes && waited + r.minutes > 180) { wakeOn(r, "a different session does items for more than 3 hours"); break; }
        h.log(`WAIT: ${r.wait}`); sh(`sleep ${r.minutes * 60}`); waited += r.minutes;
        if (panes) h.bypass(`wait ${r.minutes} minutes, then run start-next-item`);
        continue;
      }
      waited = 0;
      while (r.phase) {
        item = r.id;
        const stepInfo = { item, phase: r.phase, attempt: r.attempt };
        publish(display, { type: "step", ...stepInfo }, `${item} ${r.phase} ${r.attempt}`);
        const step = call("do-step", ...(panes ? ["--panes"] : [])), why = step.why || step.error;
        if (why) { wakeOn(r, why); break; }
        total += step.cost ?? 0;
        publish(display, { type: "check", ...stepInfo }, `${item} Checking ${r.phase}`);
        r = call("check-answer");
      }
      if (wake) break;
      if (r.result) publish(display, { type: "result", item, result: r.result }, `${item} ${r.result}`);
      if (panes && !["done", "split", "repaired"].includes(r.result)) { wakeOn(r, r.result ?? r.error ?? "an unknown receipt"); break; }
      if ((argv.includes("--once") || want) && r.result !== "repaired") stop = `one item: ${r.result}`;
      else if (total > h.config.budgetUsd["build-plan"]) stop = `the budget of ${h.config.budgetUsd["build-plan"]} USD is used`;
      else if (panes) h.bypass(`run start-next-item after the result ${r.result} of ${r.id ?? "the repair-gate step"}`);
    }
    h.log(`END: ${stop}. Cost: ${total.toFixed(2)} USD.`);
    if (wake) code = writeWake(wake.receipt, wake.why);
    else code = stop === "complete" || stop.startsWith("owner") || stop === "one item: done" || stop === "one item: split" ? 0 : 1;
    return code;
  } finally {
    const why = wake?.why ?? stop ?? "run failed";
    publish(display, { type: "end", item, code, why }, `${item ?? "Plan"} exit ${code}: ${why}`);
    rmSync(lock, { force: true });
  }
}

// The watch process loads this module synchronously. Only the scheduler and background commands return a promise.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) Promise.resolve(main(process.argv.slice(2))).then((code) => { process.exitCode = code; }, (error) => {
  console.error(error.message); process.exitCode = 1;
});
