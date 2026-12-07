---
type: process
title: Start ticket
description: Claims one board card and prepares its exact branch state.
status: verified
consumes: [../objects/crew-and-board/board-card.md, ../objects/ticket-and-land/issue-tracker-map.md, ../objects/ticket-and-land/lane-map.md]
produces: [../objects/ticket-and-land/worktree-branch.md, ../objects/ticket-and-land/ticket-plan.md]
universe: live
entity: .agents/skills/start-ticket/SKILL.md
accuracy: 100
accuracy_basis: The start skill, lead playbook, board scripts, and issue history were read.
confidence: 95
confidence_basis: The active branch tool still differs from the latest reused-checkout rule.
source_commit: f301b43316eea52157fef844f74516894a6a0a72
captured_at: 2026-12-07
---

# Start ticket

This process moves one `ready-for-agent` issue from the board into work.

## Input → Movement → Output

The input is one approved issue and one board card.
The movement checks scope, controls, overlap, and the exact checkout.
The output is one branch with a plan route.

## Why this shape

The role checks ownership before it writes code.
The worker must not build from an old map row or a stale checkout.

## Steps

1. Read the issue body and comments.
2. Check the UI control gate for a UI ticket.
3. Read the work-area map and the Repowise overlap state.
4. Claim the board card and create or enter its branch.
5. Run `npm ci`.
6. Read the exact issue and brief at the ticket commit.

Citations: `.agents/skills/start-ticket/SKILL.md:8-22`,
`docs/agents/lead.md:9-21`,
https://github.com/abossard/bossylights/issues/102,
https://github.com/abossard/bossylights/issues/315,
https://github.com/abossard/bossylights/issues/631,
https://github.com/abossard/bossylights/issues/637.

## If you change this

- **Hits:** board card, branch, Repowise, plan, UI gate, and lead brief.
- **Does not hit:** the update loop of the product.

## Surfaces

| Surface | Role |
|---|---|
| Lead or worker | claim and prepare |
| Board | hold stage |
| Git and Repowise | inspect exact state |

## See

- Objects: [board-card](../objects/crew-and-board/board-card.md)
- Skill: [start-ticket](../../../../.agents/skills/start-ticket/SKILL.md)
