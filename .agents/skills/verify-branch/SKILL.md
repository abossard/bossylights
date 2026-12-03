---
name: verify-branch
description: Use when the code of a Bossylights ticket or slice is done - "the code is done", the tests are green, before you ask for a check or a merge. Holds npm run verify, who checks which change, how to ask for the check, and the fix rounds.
---

# Verify a branch, then ask for the check

1. **Row list.** The plan ends with its row list (`ticket-plan`, part 7).
2. **Commit and push** the branch only.
3. **Verify** in the clean worktree of the branch: `nice -n 15 env CARGO_BUILD_JOBS=4 npm run verify -- <sha>`. Never edit that worktree while it runs. It records the tree for `land`. It is the one full run of the ticket: the checker runs only the narrowest tests. Before it: `principle-prove-it-works` (our rules: `docs/agents/owner-rules.md`, Skills from pstack).
4. **Ask for the check** that the table below names, with the sha, the plan and the issue. The Opus checker: start the subagent `checker`. `ux-review-2`: `tuios send-agent-message -s bossy-crew -w ux-review-2 --from "$TUIOS_PANE_ID" '<you>: verify wip/<N> at <sha> for #<N>'`, then wake it: `tuios send-text -s bossy-crew -w ux-review-2 $'read your mail\n'` (a Copilot pane does not wake on mail).
5. **Fix rounds.** Only a finding with evidence opens a fix round, at most two. The rest: one follow-up issue. A third finding of one kind: stop, mail the lead.

## Who checks what (owner, 2 Dec; the row "Scripts, docs": lead, mail 115)

| The change | Checked by | Then |
|---|---|---|
| UI (kit, catalog, words) | `ux-review-2`, Gemini | the planner's approval |
| UI that changes the real app (Blackout, pads, the window) | `ux-review-2`, and a fresh Fable checker as a second pass | the planner's approval |
| Engine and other Rust code | an Opus checker (subagent `checker`), with the failure list `docs/agents/failure-list.md` | the planner's approval |
| Scripts, docs | an Opus checker (subagent `checker`) | the planner's approval |
| Both in one ticket | each part by its row | the planner's approval |

Each checker, the UI verifier too, writes its report to `crew/reports/<N>-check.md`, `<N>` as in `wip/<N>`. The report ends with a line `Verdict: <word>`: MERGE, MERGE AFTER CHANGES or DO NOT MERGE. "LAND" is no verdict for `approve`. Two checkers of one ticket: the last one writes the verdict for all parts. `npm run approve` refuses without the report (#610). The evidence comment of the issue links the report.

| Trap | |
|---|---|
| `verify` | it runs no mutants. A red suite removes the record of the tree. Use the default target folder: e2e finds no binary in another |
| Waiting | look at the process and its expected end, not only at a notification |

Next: the checker says MERGE, the planner approves: `land-ticket`.
