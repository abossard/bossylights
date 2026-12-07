---
type: object
title: Lead playbook
description: Owns the lead queue, briefs, pull request audit, and owner relay.
cluster: crew-and-board
universe: live
status: verified
entity: docs/agents/lead.md
accuracy: 96
accuracy_basis: The launch commands are direct, while one planner row still uses the old check model.
confidence: 95
confidence_basis: The current Freehand launch is live, but line 31 still needs the new planner route.
source_commit: f301b43316eea52157fef844f74516894a6a0a72
captured_at: 2026-12-07
---

# Lead playbook

`docs/agents/lead.md` gives the lead the routine steps.
[Issue 147](https://github.com/abossard/bossylights/issues/147) holds the live queue state.

## Why this shape

The lead owns flow and audit.
The lead does not own product code or product decisions.

## Shape

1. Read the live ledger and the frontier.
2. Claim the board card.
3. Prepare the work branch and brief.
4. Read worker mail and report checks.
5. Audit a merged pull request.
6. Relay updates to the owner artifacts through the artifact session.

Citations: `docs/agents/lead.md:3-69`,
`docs/agents/orchestration.md:3-18`,
https://github.com/abossard/bossylights/issues/147,
https://github.com/abossard/bossylights/issues/274.

The `Opus explain-back` line at `docs/agents/lead.md:31` is stale.
Issue 631 controls the current planner and review route.

## Connected to

- **owns:** queue flow, brief assignment, and lead mail.
- **owned-by:** the contract for crew orchestration.
- **joins:** crew roles, worker brief, board card, and proof surfaces.
- **looks-like-but-is-not:** the planner; the lead does not choose the road.

## If you change this

- **Hits:** environment values for the watcher, pane names, brief routes, and artifact relay.
- **Does not hit:** product build scripts.

## Surfaces

| Surface | Role |
|---|---|
| Lead | follow |
| Planner | approve the road and exceptions |
| Artifact session | write owner pages |
| `#147` | hold queue state |

## See

- Source: [lead.md](../../../lead.md)
- Queue ledger: https://github.com/abossard/bossylights/issues/147
- Harness change: https://github.com/abossard/bossylights/issues/631
