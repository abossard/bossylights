---
type: object
title: Issue tracker map
description: Owns issue hierarchy, labels, parent links, and the shape for owner questions.
cluster: ticket-and-land
universe: live
status: verified
entity: docs/agents/issue-tracker.md
accuracy: 98
accuracy_basis: The tracker guide, map issue, live ledger, and format for owner issues were read.
confidence: 99
confidence_basis: The board controls current queue state, while GitHub holds public scope.
source_commit: f301b43316eea52157fef844f74516894a6a0a72
captured_at: 2026-12-07
---

# Issue tracker map

The issue tracker holds scope, acceptance rules, problems that stop work, and public evidence.
The `map` issue becomes buildable only through a spec and child tickets.

## Why this shape

GitHub gives one public record to the owner and the crew.
The hierarchy keeps a road map apart from executable tickets.

## Shape

- A map issue names a broad area.
- A spec child makes one part buildable.
- A `ready-for-agent` ticket names the map parent.
- A `ready-for-human` issue keeps manual work with the owner.
- A label on the board mirrors the active card stage.

Citations: `docs/agents/issue-tracker.md:5-28`,
https://github.com/abossard/bossylights/issues/1,
https://github.com/abossard/bossylights/issues/147,
`docs/agents/orchestration.md:59`.

## Connected to

- **owns:** public scope and label meaning.
- **owned-by:** the GitHub repository.
- **joins:** board card, plan, hand-over, and step gate.
- **looks-like-but-is-not:** the private worker brief.

## If you change this

- **Hits:** board sync, ticket intake, the format for an owner issue, and parent links.
- **Does not hit:** a product command unless the issue changes it.

## Surfaces

| Surface | Role |
|---|---|
| GitHub | hold issues and comments |
| `gh` | read and update |
| Board sync | mirror stage |
| Owner | answer manual questions |

## See

- Source: [issue-tracker.md](../../../issue-tracker.md)
- Map lifecycle: https://github.com/abossard/bossylights/issues/1
