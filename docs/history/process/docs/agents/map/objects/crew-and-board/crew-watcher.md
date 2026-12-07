---
type: object
title: Crew watcher
description: Owns local reports for unread mail, blocked work, and idle panes.
cluster: crew-and-board
universe: live
status: verified
entity: scripts/agents/crew-watch.mjs
accuracy: 96
accuracy_basis: The watcher code controls Claude wakes, while issue 631 controls the Freehand boundary.
confidence: 95
confidence_basis: The watcher is coded and tested, but live activation remains blocked.
source_commit: f301b43316eea52157fef844f74516894a6a0a72
captured_at: 2026-12-07
---

# Crew watcher

`crew-watch` observes pane state, writes reports, and wakes eligible Claude panes.
It does not type into a Freehand pane.

## Why this shape

The watcher must not change work that a pane currently owns.
It can expose blocked work without guessing the worker state.

## Shape

- The watcher scans every two minutes.
- It queues one wake line into an idle, unfocused Claude pane with unread mail.
- It reports context limits and stalled review requests.
- It reports unread Freehand panes and terminal HTTP errors.
- It does not send keys to a pane that needs input.
- It reports unread Freehand panes instead of typing into them.

Citations: `scripts/agents/crew-watch-run.mjs:8-91`,
`scripts/agents/crew-watch.mjs:4-260`,
https://github.com/abossard/bossylights/issues/473,
https://github.com/abossard/bossylights/issues/516,
https://github.com/abossard/bossylights/issues/631.

## Connected to

- **owns:** reports about pane and mail state.
- **owned-by:** the lead operational loop.
- **joins:** hand-over, lead playbook, and verify review.
- **looks-like-but-is-not:** the board watcher; it does not edit tasks.

## If you change this

- **Hits:** pane environment values, hand-over limits, mail formats, and watcher tests.
- **Does not hit:** board cards or GitHub issues.

## Surfaces

| Surface | Role |
|---|---|
| `crew-watch` | read pane state |
| Lead and planner | receive reports |
| Freehand wrapper | report and resume later |

## See

- Source: [crew-watch.mjs](../../../../../scripts/agents/crew-watch.mjs)
- Current report-only decision: https://github.com/abossard/bossylights/issues/516
