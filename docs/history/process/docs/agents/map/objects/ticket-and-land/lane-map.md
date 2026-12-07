---
type: object
title: Work-area map
description: Records ticket order and overlap risks in the planner log.
cluster: ticket-and-land
universe: leftover
status: verified
entity: research/planning/lanes.md
accuracy: 100
accuracy_basis: The live skill references and the frozen planner log were read.
confidence: 90
confidence_basis: The file remains cited, but its 3 December 2026 snapshot is old.
source_commit: f301b43316eea52157fef844f74516894a6a0a72
captured_at: 2026-12-07
---

# Work-area map

`research/planning/lanes.md` records a planner snapshot of ticket order and hot files.
The start and plan skills still tell workers to read it.

## Why this shape

The work-area map helps workers avoid the same hot files.
It is not the issue queue and it is not a current owner decision.

## Shape

- The file names the current work-area order.
- The file names shared files that carry merge risk.
- The worker checks open branches and pull requests after the map read.

Citations: `research/planning/lanes.md:1-38`,
`.agents/skills/start-ticket/SKILL.md:13`,
`.agents/skills/ticket-plan/SKILL.md:15`.

## Connected to

- **owns:** one dated planner snapshot.
- **owned-by:** the planner.
- **joins:** start ticket, plan, Repowise overlap, and board.
- **looks-like-but-is-not:** the live board; the board holds the current work list.

## If you change this

- **Hits:** ticket intake, collision checks, and planner mail.
- **Does not hit:** GitHub label state.

## Surfaces

| Surface | Role |
|---|---|
| Planner | write |
| Worker | read, then recheck current branches |
| Repowise | check overlap at the current commit |

## See

- Source: [lanes.md](../../../../../research/planning/lanes.md)
- Live skill: [start-ticket](../../../../../.agents/skills/start-ticket/SKILL.md)
