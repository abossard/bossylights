---
type: object
title: Rule ledger
description: Maps each root rule to its reason, a check, and a known gap.
cluster: rules-and-skills
universe: live
status: verified
entity: docs/agents/rules.md
accuracy: 100
accuracy_basis: The ledger, root rules, check script, and plant log were read.
confidence: 100
confidence_basis: A script checks one-to-one rule parity and required check files.
source_commit: f301b43316eea52157fef844f74516894a6a0a72
captured_at: 2026-12-07
---

# Rule ledger

`docs/agents/rules.md` maps each root rule to a check and a named gap.

## Why this shape

The root file says the rule.
The ledger says why the rule exists and how the repository checks it.

## Shape

- Each root bullet has one ledger row.
- `scripts/check-rules.mjs` checks the text.
- `docs/agents/rules-plants.md` records planted breaks.

Citations: `docs/agents/rules.md:3-23`,
`scripts/rules.mjs:73-89`, `scripts/check-rules.mjs:6-10`.

## Connected to

- **owns:** the mapping from rule text to check and gap.
- **owned-by:** the owner and the planner.
- **joins:** [entry-file](entry-file.md) and [coding-rules](coding-rules.md).
- **looks-like-but-is-not:** owner rules; the ledger does not define a new rule.

## If you change this

- **Hits:** text for the root rule, `scripts/rules.mjs`, proof output, and plant evidence.
- **Does not hit:** owner details that have no root rule.

## Surfaces

| Surface | Role |
|---|---|
| `AGENTS.md` | source text |
| `scripts/check-rules.mjs` | verify parity |
| Planner or owner | approve new rules |

## See

- Source: [rules.md](../../../rules.md)
- Plant evidence: [rules-plants.md](../../../rules-plants.md)
