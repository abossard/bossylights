---
type: object
title: Worker brief
description: Owns the ticket hand-off from lead to one worker.
cluster: crew-and-board
universe: live
status: verified
entity: .claude/decisions/crew/t-<ticket>.md
accuracy: 96
accuracy_basis: The four field groups come from the brief template.
confidence: 96
confidence_basis: Private brief files were not opened, but their contract is documented.
source_commit: f301b43316eea52157fef844f74516894a6a0a72
captured_at: 2026-12-07
---

# Worker brief

The worker brief is a private crew file for one ticket.
The tracked template defines its shape.

## Why this shape

The brief gives one worker the task and the stop rules.
It keeps private crew state outside the public issue.

## Shape

- The brief links the ticket boxes, design rule, and owner decision.
- `Kind` selects the plan and review route.
- `Owns` names the files and hand-off boundaries.
- `Out of scope` names the work that this worker must not take.
- `Planner notes` carries ticket-specific decisions.

Citations: `docs/agents/brief-template.md:1-23`,
`docs/agents/orchestration.md:5`.

## Connected to

- **owns:** one worker assignment.
- **owned-by:** the lead.
- **joins:** board card, ticket plan, and hand-over note.
- **looks-like-but-is-not:** a public issue; the brief can hold private paths.

## If you change this

- **Hits:** the lead playbook, start ticket, and crew links.
- **Does not hit:** the issue tracker unless a public field must change.

## Surfaces

| Surface | Role |
|---|---|
| Lead | write |
| Worker | read and update status |
| Planner | review ticket constraints |

## See

- Source: [brief-template.md](../../../brief-template.md)
- Contract issue: https://github.com/abossard/bossylights/issues/274
