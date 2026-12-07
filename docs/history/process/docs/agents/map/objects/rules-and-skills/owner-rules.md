---
type: object
title: Owner rules
description: Owns the standing rules that the short entry file cannot hold.
cluster: rules-and-skills
universe: live
status: verified
entity: docs/agents/owner-rules.md
accuracy: 96
accuracy_basis: The file is direct, with two explicit conflicts against current code and issues.
confidence: 96
confidence_basis: Current code exposes two conflicts that the cards mark as open.
source_commit: f301b43316eea52157fef844f74516894a6a0a72
captured_at: 2026-12-07
---

# Owner rules

`docs/agents/owner-rules.md` holds standing process and product exceptions.
Only the owner or the planner changes one.

## Why this shape

The entry file at the root stays short.
The owner rules preserve the decisions that do not fit in the root file.

## Shape

- Crew rules name the active roles, models, and limits.
- Product rules name the owner exceptions.
- Verification rules name the expected proof.
- Machine rules control load and process stops.
- Talking rules set public text and owner chat boundaries.
- The `pstack` table states where Bossylights rules override a pinned skill.
- The interim exception rule cites a `verified_human` answer and closes with its issue.

Citations: `docs/agents/owner-rules.md:3-77`.

## Connected to

- **owns:** standing details beyond `AGENTS.md`.
- **owned-by:** the owner and the planner.
- **joins:** [entry-file](entry-file.md), crew roles, and ticket review.
- **looks-like-but-is-not:** the rule ledger; the ledger maps rules to checks.

## If you change this

- **Hits:** the lead playbook, crew roles, verify process, and hand-over process.
- **Does not hit:** the check that root rules match `AGENTS.md`.

## Surfaces

| Surface | Role |
|---|---|
| Owner or planner | write and approve |
| Crew | read and apply |
| `docs/agents/orchestration.md` | carry the roles and stop rules |

## See

- Source: [owner-rules.md](../../../owner-rules.md)
- Open conflict: model and harness selection in `docs/agents/owner-rules.md:9-11`
- Open conflict: shared addresses in `docs/agents/owner-rules.md:20`
