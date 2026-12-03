// The merge guard (#609): a PreToolUse hook on Bash in .claude/settings.json. Reads the hook JSON on stdin and denies
// a merge by hand in an agent pane (merge-guard.mjs decides). Its own fault never blocks the pane: no answer, exit 0.
import { readFileSync } from "node:fs";
import { denial } from "./merge-guard.mjs";

let command = null;
try {
  command = JSON.parse(readFileSync(0, "utf8")).tool_input?.command ?? null;
} catch {
  process.exit(0);
}
const why = typeof command === "string" ? denial(command, process.env) : null;
if (why) console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: why } }));
