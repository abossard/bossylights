#!/usr/bin/env node
// The hook of the agent harness. Claude Code calls it before each tool call and before an agent stops.
// Exit code 2 refuses the call, and the text on stderr goes to the agent.
// It acts only while a step of the harness is active. Then its limits apply to each session in this repository.
// The role comes from the headless call, or from the active step in harness/out/state.json.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import { covers, parsePlan } from "./run.mjs";

const WRITE_TOOLS = ["Edit", "Write", "MultiEdit", "NotebookEdit"];
const GIT = /\bgit\s+(?:-\S+\s+)*(push|commit|stash|rebase|merge|reset|clean|switch|worktree|tag|branch\s+-[dDmM]|checkout\s+-[bB])\b/;

/** The reason to refuse a tool call, or null. */
export function refuse({ role, root, testDir, mayChangeGate, item }, tool, input) {
  if (tool === "Bash") {
    const command = String(input.command ?? "");
    const git = GIT.exec(command);
    if (git) return `The script owns git ${git[1].split(/\s/)[0]}. Do not run it. Leave your changes in the tree.`;
    if (/--no-verify\b/.test(command)) return "Do not skip a check with --no-verify.";
    if (/\bgh\s+(pr|release|repo)\b/.test(command)) return "Do not make a pull request, a release or a repository.";
    return null;
  }
  if (!WRITE_TOOLS.includes(tool)) return null;
  const target = resolve(root, String(input.file_path ?? input.notebook_path ?? ""));
  const rel = relative(root, target);
  if (rel === `harness/out/${item}/${role}-answer.json`) return null;
  if (role === "plan" || role === "review") return `The ${role} agent must not change a file. Write only your answer file.`;
  const inside = !rel.startsWith("..") && !isAbsolute(rel);
  if (!inside) return relative(tmpdir(), target).startsWith("..") && !target.startsWith("/tmp/") && !target.startsWith("/private/tmp/") ? `Do not write outside the repository: ${target}` : null;
  if (rel.startsWith(".claude/")) return "Do not change .claude/.";
  if (rel.startsWith("harness/") && !(rel === "harness/config.json" && mayChangeGate)) return "Do not change the harness. Only H1 to H5 can change harness/config.json.";
  if ((role === "test" || role === "retest") && !rel.startsWith("e2e/")) return `The test agent writes only in e2e/. It does not write the implementation: ${rel}`;
  if ((role === "build" || role === "repair") && rel.startsWith(`${testDir}/`)) return `Only the test agent can change a test: ${rel}. If the test is wrong, say why in "notes" and stop.`;
  return null;
}

/** The reason why the agent cannot stop yet, or null. */
function refuseStop({ role, root, testDir, item, itemTest }, event) {
  if (event.stop_hook_active || !process.env.HARNESS_ROLE || !["test", "build"].includes(role)) return null;
  const dir = join(root, testDir);
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".spec.ts")).map((f) => `${testDir}/${f}`).filter((f) => covers(readFileSync(join(root, f), "utf8"), item)) : [];
  const counter = join(root, "harness/out", item, "stops");
  const count = existsSync(counter) ? Number(readFileSync(counter, "utf8")) : 0;
  if (count >= 2) return null;
  const again = (why) => { mkdirSync(join(root, "harness/out", item), { recursive: true }); writeFileSync(counter, String(count + 1)); return why; };
  if (role === "test") return files.length ? null : again(`No test in ${testDir} has the tag @${item}. Add the tag to the test that covers the item before you stop.`);
  if (!files.length) return null;
  const r = spawnSync(itemTest.replace("{files}", files.join(" ")), { cwd: root, shell: true, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.status === 0) return null;
  const tail = `${r.stdout ?? ""}${r.stderr ?? ""}`.trimEnd().split("\n").slice(-40).join("\n");
  return again(`ERROR: the test of ${item} does not pass. Repair the implementation, not the test.\n${tail}`);
}

function main() {
  const event = JSON.parse(readFileSync(0, "utf8") || "{}");
  const root = process.env.HARNESS_ROOT ?? process.env.CLAUDE_PROJECT_DIR ?? event.cwd;
  if (!root || !existsSync(join(root, "harness/config.json"))) return 0;
  const statePath = join(root, "harness/out/state.json");
  const state = existsSync(statePath) ? JSON.parse(readFileSync(statePath, "utf8")) : null;
  const role = process.env.HARNESS_ROLE ?? state?.phase;
  if (!role) return 0;
  const config = JSON.parse(readFileSync(join(root, "harness/config.json"), "utf8"));
  const item = process.env.HARNESS_ITEM ?? state?.item.id ?? "";
  const entry = parsePlan(readFileSync(join(root, "PLAN.md"), "utf8")).find((it) => it.id === item);
  const context = { role, root, item, testDir: config.testDir, itemTest: config.itemTest, mayChangeGate: config.mayChangeGate.includes(entry?.parent ?? item) };
  const why = event.hook_event_name === "Stop" ? refuseStop(context, event) : refuse(context, event.tool_name, event.tool_input ?? {});
  if (!why) return 0;
  process.stderr.write(`${why}\n`);
  return 2;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) process.exit(main());
