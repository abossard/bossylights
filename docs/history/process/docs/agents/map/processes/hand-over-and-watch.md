---
type: process
title: Hand over and watch
description: Moves stopped work into durable records and exposes blocked crew state.
status: verified
consumes: [../objects/ticket-and-land/hand-over-note.md, ../objects/crew-and-board/crew-watcher.md, ../objects/crew-and-board/board-card.md]
produces: [../objects/ticket-and-land/hand-over-note.md]
universe: live
entity: .agents/skills/hand-over/SKILL.md
accuracy: 95
accuracy_basis: The live hand-over skill controls the steps, while #631 controls the context boundary.
confidence: 94
confidence_basis: The active context threshold differs by harness and remains visible.
source_commit: f301b43316eea52157fef844f74516894a6a0a72
captured_at: 2026-12-07
---

# Hand over and watch

This process stores enough state for another role to continue.

## Input → Movement → Output

The input is stopped, finished, or blocked work.
The movement writes a branch, evidence, status, and exact next step.
The output is a durable issue comment, released card, and lead report.

## Why this shape

The next role must not need the old pane.
The public note gives a stable state even when a private crew file is gone.

## Steps

1. Push the branch when the role owns a branch.
2. Write the seven hand-over parts on the ticket.
3. Record the exact command and its exit code.
4. Release or finish the board card.
5. Mail the lead.
6. Stop when no new safe action remains.

Citations: `.agents/skills/hand-over/SKILL.md:8-41`,
`scripts/agents/board-watch:2-19`,
`scripts/agents/crew-watch.mjs:176-260`,
https://github.com/abossard/bossylights/issues/516,
https://github.com/abossard/bossylights/issues/614,
https://github.com/abossard/bossylights/issues/631.

## If you change this

- **Hits:** issue comments, board cards, pane watcher, and mail checks.
- **Does not hit:** the product branch while it stays unchanged.

## Surfaces

| Surface | Role |
|---|---|
| Stopping role | write |
| Next role | read |
| Lead | release or reassign |

## See

- Objects: [hand-over-note](../objects/ticket-and-land/hand-over-note.md)
- Skill: [hand-over](../../../../.agents/skills/hand-over/SKILL.md)
