---
type: object
title: Worktree and branch
description: Owns one ticket branch and the shared checkout limits.
cluster: ticket-and-land
universe: live
status: verified
entity: wip/<N>
accuracy: 100
accuracy_basis: The start skill, merge scripts, worktree issue, and owner decision were read.
confidence: 93
confidence_basis: Issue 631 supersedes the one-worktree-per-ticket playbook, but tools still use that model.
source_commit: f301b43316eea52157fef844f74516894a6a0a72
captured_at: 2026-12-07
---

# Worktree and branch

The branch name `wip/<N>` identifies one ticket.
The owner now caps registered worktrees at two normally and three at most.
The count includes `main`.

## Why this shape

One branch keeps the ticket evidence together.
The worktree cap avoids stale panes and duplicated verification state.

## Shape

- `main` keeps one Repowise index.
- One writer checkout and one verifier checkout may be reused.
- A checkout detaches from the branch before the merge command if the lead reuses it.
- A writer never pushes `main`.
- The lead owns safe checkout removal.

Citations: `.agents/skills/start-ticket/SKILL.md:8-22`,
`scripts/land.mjs:1-86`,
https://github.com/abossard/bossylights/issues/315,
https://github.com/abossard/bossylights/issues/631,
https://github.com/abossard/bossylights/issues/637.

## Connected to

- **owns:** branch and checkout state for one ticket.
- **owned-by:** the lead and the assigned role.
- **joins:** ticket plan, Repowise index, verify record, and merge command.
- **looks-like-but-is-not:** the GitHub base branch; a worktree does not change it.

## If you change this

- **Hits:** start ticket, Repowise, verify, `npm run land`, and checkout cleanup.
- **Does not hit:** the state model of the product.

## Surfaces

| Surface | Role |
|---|---|
| Lead | create, reserve, and remove |
| Worker or verifier | use without overlap |
| `git worktree` | enforce registrations |

## See

- Skill: [start-ticket](../../../../../.agents/skills/start-ticket/SKILL.md)
- Current cap: https://github.com/abossard/bossylights/issues/631
