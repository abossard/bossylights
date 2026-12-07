---
type: process
title: Approve and merge
description: Opens the verified pull request and lets required checks merge it.
status: verified
consumes: [../objects/ticket-and-land/worktree-branch.md, ../objects/ticket-and-land/verify-record.md, ../objects/checks-and-proof/night-kit.md, ../objects/rules-and-skills/public-text.md]
produces: [../objects/ticket-and-land/issue-tracker-map.md]
universe: live
entity: scripts/land-run.mjs
accuracy: 96
accuracy_basis: The card combines the merge-command skill, reused-checkout rule, and open guard after a merge.
confidence: 95
confidence_basis: The merge command is live, but proposals for guards after a merge remain open.
source_commit: f301b43316eea52157fef844f74516894a6a0a72
captured_at: 2026-12-07
---

# Approve and merge

This process moves one verified tree into a GitHub pull request.

## Input → Movement → Output

The input is a clean tree with a verify record, a functional verdict, and planner approval.
The movement checks the tree, writes STE public text, and opens auto-merge.
The output is a squash pull request that waits on required checks.

## Why this shape

The local record proves the exact tree.
GitHub remains the final owner of the protected branch.

## Steps

1. Read the `MERGE` report and the verify record.
2. Stop if the branch, tree, or plan does not match.
3. Write one STE merge message.
4. Ask the planner for approval. Its approval is always last.
5. Stop if the planner does not approve the exact tree and message.
6. Run the command from the main checkout. Detach a reused checkout only after both tips match.
7. Run `npm run land -- wip/<N> <message-file>`, then do not wait for CI.
8. Add the pull request URL and close the final part of the issue.
9. Mail the lead, then stop without waiting for the merge.

Citations: `.agents/skills/land-ticket/SKILL.md:8-34`,
`scripts/land-run.mjs:1-74`,
`scripts/land.mjs:1-86`,
https://github.com/abossard/bossylights/issues/383,
https://github.com/abossard/bossylights/issues/616,
https://github.com/abossard/bossylights/issues/656.

## If you change this

- **Hits:** verify records, public text, branch protection, proof checks, and issue state.
- **Does not hit:** how code tests are selected after the pull request starts.

## Surfaces

| Surface | Role |
|---|---|
| Worker | write, obtain approval, and run |
| Planner | give the final approval |
| Lead | receive the pull request report |
| GitHub | run required checks |
| Pull request | hold the merge state |

## See

- Objects: [verify-record](../objects/ticket-and-land/verify-record.md)
- Skill: [land-ticket](../../../../.agents/skills/land-ticket/SKILL.md)
