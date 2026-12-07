---
type: catalog
title: Process map contract
description: Defines the scope, universes, and status of the map.
accuracy: 100
accuracy_basis: The scope and rules follow the pinned ICM System map method.
confidence: 96
confidence_basis: Repository checks and two evidence reviews test the scope.
---

# Process map contract

This workspace maps the Bossylights process, not the product design.
The tracked repository and all open and closed GitHub issues provide the evidence.
No card replaces an owner document.

## Universes

| Universe | Meaning | Use |
|---|---|---|
| live | Current rule or active process | Implement and cite |
| leftover | Present, but no longer the main path | Change only when in scope |
| ghost | Named or filed, but not active | Do not implement |

## Inputs

- Reference (every run): `../../../AGENTS.md`
- Reference (every run): `../orchestration.md`
- Reference (every run): `_meta/schema.md`

Do NOT load: all cards at once, product code, or raw issue lists.

## Process

1. Start at [AGENTS.md](AGENTS.md).
2. Open the route that matches the task.
3. Read the card sources before you change a load-bearing rule.
4. Run the map tools after a card change.

## Outputs

- `objects/` holds nouns, owners, rules, and durable files.
- `processes/` holds repeated movements that the crew follows.
- `effects/` routes a change to the first-order effects.
- `sources/` records the evidence coverage and its gaps.

## Check

Run `npm run test:process-map` from the repository root.
Regenerate indexes with `python3 -B -I docs/agents/map/_tools/index.py <folder>`.
A cold reader must reach one cited card within two reads.
