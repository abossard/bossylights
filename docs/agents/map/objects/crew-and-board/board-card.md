---
type: object
title: Board card
description: Owns one issue on the tuios board and mirrors its work stage.
cluster: crew-and-board
universe: live
status: verified
entity: scripts/agents/board-sync
accuracy: 100
accuracy_basis: The scripts for the board and the rules for the issue map were read.
confidence: 100
confidence_basis: Unit tests and live scripts define the same stage names.
source_commit: f301b43316eea52157fef844f74516894a6a0a72
captured_at: 2026-12-07
---

# Board card

The tuios board is the single work list.
`board-sync` maps open GitHub issues to one card per issue.

## Why this shape

The board gives panes a local queue.
Labels let GitHub show the same work stage.

## Shape

- Open issues become cards named `#N <title>`.
- `ready-for-human` cards use `--ask-first`.
- Closed issues move to `done`.
- Card stages mirror `board:plan`, `board:doing`, `board:verify`, and `board:review`.
- `parked`, `prio:not-now`, `prio:later`, and `orchestrator` issues stay off the board.

Citations: `scripts/agents/board-sync:18-69`,
`scripts/agents/board-watch:2-19`,
`docs/agents/issue-tracker.md:5-28`.

## Connected to

- **owns:** local work state for one issue.
- **owned-by:** the tuios board.
- **joins:** issue tracker, start ticket, and hand-over.
- **looks-like-but-is-not:** a GitHub assignee; the card controls the queue.

## If you change this

- **Hits:** the skills for start and hand-over, labels, and the watcher.
- **Does not hit:** verify records.

## Surfaces

| Surface | Role |
|---|---|
| `board-sync` | read issues and write cards |
| `board-watch` | start a sync |
| Worker | update the task stage |
| GitHub labels | show the mirror stage |

## See

- Source: [board-sync](../../../../../scripts/agents/board-sync)
- Map rule: https://github.com/abossard/bossylights/issues/1
- Queue state: https://github.com/abossard/bossylights/issues/147
