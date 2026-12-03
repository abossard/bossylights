import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { commandsOf, denial } from "./merge-guard.mjs";

// [command, the simple commands in it, as words]
const splitCases = [
  ["gh pr view 12", [["gh", "pr", "view", "12"]]],
  ["cd x && gh pr merge 1; ls | wc -l\necho a || b & c", [["cd", "x"], ["gh", "pr", "merge", "1"], ["ls"], ["wc", "-l"], ["echo", "a"], ["b"], ["c"]]],
  [`gh issue comment 9 --body "no gh pr merge; ever" -R 'o/r'`, [["gh", "issue", "comment", "9", "--body", "no gh pr merge; ever", "-R", "o/r"]]],
  ["echo $(gh pr merge 1) `gh pr merge 2`", [["echo"], ["gh", "pr", "merge", "1"], ["gh", "pr", "merge", "2"]]],
  [`echo "a \\" b" c\\ d`, [["echo", `a " b`, "c d"]]],
];
for (const [command, commands] of splitCases) {
  test(`merge guard split: ${JSON.stringify(command)}`, () => assert.deepEqual(commandsOf(command), commands));
}

const pane = { TUIOS_PANE_ID: "c581ee21" };
// [row of plans/609.md, command, denied in an agent pane]. The owner (no TUIOS_PANE_ID) is never denied.
const guardCases = [
  ["H1", "gh pr merge 12 --auto --squash", true],
  ["H2", "gh pr merge 12", true],
  ["H3", "cd x && gh pr merge --auto wip/9", true],
  ["H3", "ls; gh pr merge 12", true],
  ["H3", "true | gh pr merge 12", true],
  ["H3", "echo a\ngh pr merge 12", true],
  ["H3", "echo $(gh pr merge 12)", true],
  ["H3", "GH_TOKEN=x /opt/homebrew/bin/gh pr merge 12", true],
  ["H3", "env GH_TOKEN=x gh pr merge 12", true],
  ["H4", "gh pr merge 12 --disable-auto", false],
  ["H5", `gh api graphql -f query='mutation { enablePullRequestAutoMerge(input: {pullRequestId: "x"}) { clientMutationId } }'`, true],
  ["H5", `gh api graphql -f query='mutation { mergePullRequest(input: {pullRequestId: "x"}) { clientMutationId } }'`, true],
  ["H6", "gh api repos/o/r/pulls/12/merge -X PUT", true],
  ["H6", "gh api -X PUT /repos/o/r/pulls/12/merge", true],
  ["H7", "gh pr view 12", false],
  ["H7", "npm run land -- wip/9 m", false],
  ["H7", "gh api repos/o/r/pulls/12", false],
  ["H9", "gh -R o/r pr merge 12", true],
  ["H9", "gh --repo o/r pr merge 12", true],
  ["H9", "gh --repo=o/r pr merge 12", true],
  ["H10", `gh issue comment 9 --body "do not run gh pr merge"`, false],
  ["H10", `git commit -m "the hook denies gh pr merge"`, false],
  ["H11", "tuios send-agent-message -w lead 'gh pr merge is denied'", false],
  ["H12", `grep -rn "gh pr merge" docs`, false],
  ["H13", `bash -c "gh pr merge 12"`, false],
  ["H14", "gh alias set pm 'pr merge --auto'", true],
  ["H14", "gh alias set pv 'pr view'", false],
  ["H14", "gh alias set --shell pm 'gh pr merge $1'", true],
  ["H9", "gh pr -R o/r merge 12", true],
  ["H9", "gh pr --repo=o/r merge 12", true],
  ["H15", "time gh pr merge 12", true],
  ["H15", "command gh pr merge 12", true],
  ["H15", "nohup gh pr merge 12", true],
  ["H15", "echo 12 | xargs gh pr merge", true],
  ["H15", "{ gh pr merge 12; }", true],
  ["H15", "exec gh pr merge 12", true],
];
for (const [row, command, denied] of guardCases) {
  test(`merge guard ${row}: ${JSON.stringify(command)}: ${denied ? "denied in an agent pane" : "allowed"}`, () => {
    if (denied) assert.match(denial(command, pane), /only npm run land turns auto-merge on/);
    else assert.equal(denial(command, pane), null);
    assert.equal(denial(command, {}), null, "the owner is denied");
  });
}

const run = join(import.meta.dirname, "merge-guard-run.mjs");
// [H8 and the hook protocol: stdin, env, the decision on stdout or none]
const hookCases = [
  ["an agent pane, a merge: deny", JSON.stringify({ tool_name: "Bash", tool_input: { command: "gh pr merge 12" } }), pane, "deny"],
  ["an agent pane, a view: no answer", JSON.stringify({ tool_name: "Bash", tool_input: { command: "gh pr view 12" } }), pane, null],
  ["the owner, a merge: no answer", JSON.stringify({ tool_name: "Bash", tool_input: { command: "gh pr merge 12" } }), {}, null],
  ["H8: stdin is no JSON: no answer, exit 0", "not json", pane, null],
  ["H8: no command: no answer, exit 0", JSON.stringify({ tool_name: "Bash", tool_input: {} }), pane, null],
];
for (const [name, stdin, env, decision] of hookCases) {
  test(`merge guard hook: ${name}`, () => {
    const base = Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== "TUIOS_PANE_ID"));
    const r = spawnSync(process.execPath, [run], { input: stdin, env: { ...base, ...env }, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    if (decision === null) assert.equal(r.stdout, "");
    else assert.equal(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision, decision);
  });
}

test("merge guard hook: .claude/settings.json runs it before each Bash call", () => {
  const root = join(import.meta.dirname, "../..");
  const settings = JSON.parse(readFileSync(join(root, ".claude/settings.json"), "utf8"));
  const commands = (settings.hooks?.PreToolUse ?? []).filter((h) => h.matcher === "Bash").flatMap((h) => h.hooks.map((x) => x.command));
  const hook = commands.find((c) => c.includes("scripts/agents/merge-guard-run.mjs"));
  assert.ok(hook, "no PreToolUse hook on Bash runs merge-guard-run.mjs");
  assert.match(hook, /\$CLAUDE_PROJECT_DIR/, "a relative path fails when the pane is in another folder");
  assert.ok(existsSync(join(root, "scripts/agents/merge-guard-run.mjs")));
});
