---
name: verify-branch
description: Use when the code of a Bossylights ticket or slice is done - "the code is done", the tests are green, before you ask for a check or a merge. Holds npm run verify, who checks which change, how to ask for the check, and the fix rounds.
---

# Verify a branch, then ask for the check

1. **Row list.** End the plan with the row list: each row and cell beside its test.
2. **Commit and push** the branch only.
3. **Verify** in the clean worktree of the branch: `nice -n 15 env CARGO_BUILD_JOBS=4 npm run verify -- <sha>`. Never edit that worktree while it runs. It records the tree for `land`.
4. **Ask for the check** that the table below names. Send the sha, the plan and the issue.
5. **Fix rounds.** Only a finding with evidence opens a fix round, at most two. The rest: one follow-up issue. A third finding of one kind: stop, mail the lead.

## Who checks what (owner, 2 Dec)

| The change | Checked by | Then |
|---|---|---|
| UI (kit, catalog, words) | `ux-review-2`, Gemini | the planner's approval |
| UI that changes the real app (Blackout, pads, the window) | `ux-review-2`, and a fresh Fable checker as a second pass | the planner's approval |
| Engine and other Rust code | an Opus checker (subagent `checker`), with the failure list `docs/agents/failure-list.md` | the planner's approval |
| Both in one ticket | each part by its row | the planner's approval |

The checker writes its report to `crew/reports/<N>-check.md`.

| Trap | |
|---|---|
| `verify` | it runs no mutants. A red suite removes the record of the tree. Use the default target folder: e2e finds no binary in another |
| Waiting | look at the process and its expected end, not only at a notification |

Next: the checker says MERGE, the planner approves: `land-ticket`.
