#!/usr/bin/env node
// The hook of the agent harness. Claude Code calls it before each tool call and before an agent stops.
// Exit code 2 refuses the call, and the text on stderr goes to the agent.
// It acts only in a worker session: the headless call or the orchestrator gives it HARNESS_ROLE.
// The orchestrator and the owner can work while a step is active. The item comes from the headless call, or from harness/out/state.json.

import { existsSync, readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import { covers, isTestItem, toolingOf } from "./run.mjs";
import { headItem } from "./plan.mjs";

const WRITE_TOOLS = ["Edit", "Write", "MultiEdit", "NotebookEdit"];
const SUITE = /\b(npm\s+(?:test|run\s+test(?::e2e|:rust)?)(?=\s|$|[;&|])|cargo\s+(?:test|clippy)\s+(?:\S+\s+)*--workspace\b|playwright\s+test\s*(?:$|[;&|>]))/;
// The git subcommand after the options of git. An option with a value, for example `-C <path>` or `-c core.hooksPath=<path>`, takes 2 words.
const GIT = /\bgit\s+(?:(?:-C|-c|--git-dir|--work-tree|--namespace|--exec-path|--config-env)\s+(?:"[^"]*"|'[^']*'|\S+)\s+|-\S+\s+)*(push|commit|stash|rebase|merge|reset|clean|switch|worktree|tag|branch|checkout\s+-[bB])\b/;
const COPY = /(?:^|[;&|(]|\b(?:then|do))\s*(?:\w+=\S*\s+)*(cp|rsync|mv)\s+([^;&|)]*)/g;

/** The cp, rsync or mv that puts a file of the repository into a different folder: outside the repository, or into harness/out/. */
function copyOut(root, command) {
  const where = (p) => { const rel = relative(root, p); return rel.startsWith("..") || isAbsolute(rel) ? "outside" : rel === "harness/out" || rel.startsWith("harness/out/") ? "out" : "repo"; };
  for (const m of command.matchAll(COPY)) {
    const paths = m[2].split(/\s\d*[<>]/)[0].trim().split(/\s+/).filter((a) => a && !a.startsWith("-"))
      .map((a) => resolve(root, a.replace(/^["']|["']$/g, "").replace(/^~(?=\/|$)/, homedir())));
    if (paths.length < 2) continue;
    const to = where(paths.at(-1));
    if (to !== "repo" && paths.slice(0, -1).some((p) => where(p) === "repo")) return m[1];
  }
  return null;
}

/** The reason to refuse a tool call, or null. */
export function refuse({ role, root, testDir, mayChangeGate, item, gateScripts = [], tooling = [] }, tool, input) {
  const answerOnly = role === "size-item" || role === "review";
  if (tool === "Bash") {
    const command = String(input.command ?? "");
    const git = GIT.exec(command);
    if (git && /^(worktree|branch|switch|checkout)/.test(git[1])) return "All work stays in the assigned checkout. Do not make a worktree or a branch.";
    if (git) return `The script owns git ${git[1].split(/\s/)[0]}. Do not run it. Leave your changes in the tree.`;
    const copy = copyOut(root, command);
    if (copy) return `Do not ${copy} files of the repository to a different folder. All work happens in this checkout. Read a file where it is.`;
    const suite = SUITE.exec(command);
    if (suite) {
      const allowed = answerOnly ? "Write only the answer file." : role === "scout" ? "Use only the probe in your brief." : `Run only the checks in your brief for ${item}.`;
      return `Do not run the full suite (${suite[1]}). ${allowed} The harness selects focused checks when safe. Otherwise it runs the full suite.`;
    }
    if (/--no-verify\b/.test(command)) return "Do not skip a check with --no-verify.";
    if (/\bgh\s+(pr|release|repo)\b/.test(command)) return "Do not make a pull request, a release or a repository.";
    return null;
  }
  if (!WRITE_TOOLS.includes(tool)) return null;
  const target = resolve(root, String(input.file_path ?? input.notebook_path ?? ""));
  const rel = relative(root, target);
  if (rel === `harness/out/${item}/${role}-answer.json`) return null;
  if (answerOnly) return `Write only the answer file for ${role}.`;
  const inside = !rel.startsWith("..") && !isAbsolute(rel);
  if (!inside) return relative(tmpdir(), target).startsWith("..") && !target.startsWith("/tmp/") && !target.startsWith("/private/tmp/") ? `Do not write outside the repository: ${target}` : null;
  if (rel.startsWith(".claude/")) return "Do not change .claude/.";
  if (rel.startsWith("plan/")) return "Only the script changes the plan: plan/.";
  if (/^harness\/out\/(state|progress)\.json$/.test(rel)) return "Do not change the state of the harness.";
  if (rel.startsWith("harness/") && !rel.startsWith("harness/out/") && !(rel === "harness/config.json" && mayChangeGate)) return "Do not change the harness. Only an item in mayChangeGate of harness/config.json can change that file.";
  // .cargo/mutants.toml is the exclude list of the mutation tests: only the test agent adds a mutant to it, with its reason.
  const rustTest = /^crates\/[^/]+\/(tests|oracle)\//.test(rel), mutants = rel === ".cargo/mutants.toml";
  // A test item also changes each file of the test tooling that its text names in backticks: `tooling`.
  if ((role === "write-tests" || role === "change-locked-tests") && !rel.startsWith("e2e/") && !rustTest && !mutants && !["DECISIONS.md", "GLOSSARY.md"].includes(rel) && !/^decisions\/[^/]+\.md$/.test(rel) && !tooling.includes(rel)) return `The test agent writes only in e2e/, crates/*/tests/, crates/*/oracle/, .cargo/mutants.toml, DECISIONS.md, decisions/, GLOSSARY.md and the files of the test tooling (playwright.config.*, scripts/*) that the text of a test item names in backticks. It does not write the implementation: ${rel}`;
  const build = role === "write-code" || role === "repair-gate";
  if (build && (rel.startsWith("e2e/") || rel.startsWith(`${testDir}/`) || rustTest)) return `Only the test agent can change a test: ${rel}. ` +
    (role === "write-code" ? 'If the test is wrong, answer with the status "test_wrong".' : 'If the test is wrong, explain why in "notes".');
  if (build && mutants) return "Only the test agent adds a mutant to the exclude list of the mutation tests: .cargo/mutants.toml.";
  if (build && !mayChangeGate && (/^playwright\.config\./.test(rel) || gateScripts.includes(rel))) return `The build agent does not change a file of the full test run: ${rel}.`;
  return null;
}

/** The reason why the test agent cannot stop yet, or null. The script runs the tests, so the hook runs none. */
function refuseStop({ role, root, testDir, item, testItem }, event) {
  if (event.stop_hook_active || !process.env.HARNESS_ROLE || role !== "write-tests" || testItem) return null;
  const dir = join(root, testDir);
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".spec.ts")).map((f) => `${testDir}/${f}`).filter((f) => covers(readFileSync(join(root, f), "utf8"), item)) : [];
  const counter = join(root, "harness/out", item, "stops");
  const count = existsSync(counter) ? Number(readFileSync(counter, "utf8")) : 0;
  if (count >= 2) return null;
  const again = (why) => { mkdirSync(join(root, "harness/out", item), { recursive: true }); writeFileSync(counter, String(count + 1)); return why; };
  return files.length ? null : again(`No test in ${testDir} has the tag @${item}. Add the tag to the test that covers the item before you stop.`);
}

function main() {
  const event = JSON.parse(readFileSync(0, "utf8") || "{}");
  const root = process.env.HARNESS_ROOT ?? process.env.CLAUDE_PROJECT_DIR ?? event.cwd;
  if (!root || !existsSync(join(root, "harness/config.json"))) return 0;
  const role = process.env.HARNESS_ROLE;
  if (!role) return 0;
  const statePath = join(root, "harness/out/state.json");
  const state = existsSync(statePath) ? JSON.parse(readFileSync(statePath, "utf8")) : null;
  const config = JSON.parse(readFileSync(join(root, "harness/config.json"), "utf8"));
  const item = process.env.HARNESS_ITEM ?? state?.item.id ?? "";
  // The item as HEAD has it: an agent that renames a folder in plan/ gets no more rights.
  let entry = null;
  try { entry = item ? headItem(root, item) : null; } catch { entry = null; }
  const context = { role, root, item, testDir: config.testDir, mayChangeGate: config.mayChangeGate.includes(entry?.parent ?? item), testItem: isTestItem(entry), gateScripts: config.gateScripts ?? [], tooling: isTestItem(entry) ? toolingOf(entry) : [] };
  const why = event.hook_event_name === "Stop" ? refuseStop(context, event) : refuse(context, event.tool_name, event.tool_input ?? {});
  if (!why) return 0;
  process.stderr.write(`${why}\n`);
  return 2;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) process.exit(main());
