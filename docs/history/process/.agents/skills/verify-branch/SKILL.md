---
name: verify-branch
description: Use when the code of a Bossylights ticket or slice is done - "the code is done", the tests are green, before you ask for a check or a merge. Holds npm run verify, who checks which change, how to ask for the check, and the fix rounds.
---

# Verify a branch, then ask for the check

1. **Row list.** The plan ends with its row list (`ticket-plan`, part 7).
2. **Commit and push** the branch only.
3. **Verify** in the clean worktree of the branch: `nice -n 15 env CARGO_BUILD_JOBS=4 npm run verify -- <sha>`. Never edit that worktree while it runs. It records the tree for `land`. It is the one full run of the ticket: the checker runs only the narrowest tests. Before it: `principle-prove-it-works` (our rules: `docs/agents/owner-rules.md`, Skills from pstack).
4. **Ask for the functional check.** Send the exact SHA, the issue, the user's actions and the independent expected results to the verifier. For a visible change, use `ux-review-2`. For other changes, ask the lead for a verifier. Do not send a source diff for this check.
5. **Fix rounds.** Only a finding with evidence opens a fix round, at most two. The rest: one follow-up issue. A third finding of one kind: stop, mail the lead.

A builder may use [Repowise](../use-repowise/SKILL.md) to find candidate tests. The functional verifier uses the product, not the code index.

## Check the result as the user would

The verifier uses a clean copy of the exact commit. It does not read source code or a diff. The [owner rules](../../../docs/agents/owner-rules.md#verification) list the sources for expected answers. QLC+ behavior is not a source.

| Change | What the verifier does |
|---|---|
| Product | For a visible change, start the real engine and UI in the engine slot. Use the controls at desktop and phone width. If there is no screen, send the user's controller or window input to the real engine. Check what the user sees and the bytes that the real output sends. |
| Crew script | Run the script as a crew pane would. Try good inputs and plant a bad input. Check what the pane sees. |
| Docs or design | Follow the instructions or try the scenarios in a fresh pane. Check that the steps give the result that the text describes. |

The verifier writes its report to `crew/reports/<N>-check.md` in the main checkout. Link the screenshots and captured bytes where applicable. Name what the verifier did not check.

| Trap | |
|---|---|
| `verify` | it runs no mutants. A red suite removes the record of the tree. Use the default target folder: e2e finds no binary in another |
| Waiting | look at the process and its expected end, not only at a notification |

Next: the checker says MERGE, the planner approves: `land-ticket`.
