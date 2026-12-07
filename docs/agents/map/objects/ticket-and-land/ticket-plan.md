---
type: object
title: Ticket plan
description: Owns the approved plan for one ticket.
cluster: ticket-and-land
universe: live
status: verified
entity: plans/<N>.md
accuracy: 100
accuracy_basis: The plan skill, plan examples, and process issues were read.
confidence: 98
confidence_basis: The plan shape is current, but approval models changed in issue 631.
source_commit: f301b43316eea52157fef844f74516894a6a0a72
captured_at: 2026-12-07
---

# Ticket plan

`plans/<N>.md` records the approved route for one ticket.
The plan stays in Git after the work ends.

## Why this shape

The plan makes state, evidence, files, edges, and output bytes visible before code.
It gives the reviewer one expected route.

## Shape

1. Slices
2. State rows
3. Expected answers
4. Files
5. Edges
6. Bytes
7. Row list

Citations: `.agents/skills/ticket-plan/SKILL.md:8-46`,
`docs/agents/lead.md:31`,
https://github.com/abossard/bossylights/issues/315,
https://github.com/abossard/bossylights/issues/472.

## Connected to

- **owns:** the approved ticket route and expected proof.
- **owned-by:** the planner.
- **joins:** worktree branch, build process, and verify process.
- **looks-like-but-is-not:** a product spec; the plan names one ticket.

## If you change this

- **Hits:** plan review, reviewer prompts, verify row checks, and planned files.
- **Does not hit:** the issue's public acceptance facts unless the owner changes them.

## Surfaces

| Surface | Role |
|---|---|
| Worker | write and follow |
| Planner | approve |
| Reviewer | inspect the exact plan commit |
| Reviewer | compare the branch with the row list |

## See

- Skill: [ticket-plan](../../../../../.agents/skills/ticket-plan/SKILL.md)
- Process issue: https://github.com/abossard/bossylights/issues/472
