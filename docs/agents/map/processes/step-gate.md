---
type: process
title: Step gate
description: Reviews a completed road step before the next step starts.
status: verified
consumes: [../objects/rules-and-skills/rule-ledger.md, ../objects/checks-and-proof/proof-table.md, ../objects/ticket-and-land/issue-tracker-map.md]
produces: [../objects/ticket-and-land/issue-tracker-map.md]
universe: live
entity: docs/agents/orchestration.md
accuracy: 100
accuracy_basis: The gate contract, gate records, and closed gate issues were read.
confidence: 99
confidence_basis: Gate form is stable, while reviewer models changed in issue 631.
source_commit: f301b43316eea52157fef844f74516894a6a0a72
captured_at: 2026-12-07
---

# Step gate

This process reviews one completed road step as a fresh repository state.

## Input → Movement → Output

The input is a completed road step and its checked product.
The movement checks rules, depth, numbers, tests, and doc truth.
The output is a pass or a set of evidence-backed gate issues.

## Why this shape

The gate prevents the next roadmap step from inheriting a hidden break.
The reviewer does not use worker reports as the main evidence.

## Steps

1. Read the repository at the gate commit.
2. Check rules, module depth, and product behaviour.
3. Check truth in docs and measured numbers.
4. File one `gate-finding` issue for each numbered failure.
5. Return `pass` or `fix first`.
6. Write the next spec and blocked tickets only after the pass.

Citations: `docs/agents/orchestration.md:64-66`,
`docs/history/gate-1.md:1-106`,
`docs/history/gate-2.md:1-92`,
https://github.com/abossard/bossylights/issues/109,
https://github.com/abossard/bossylights/issues/141,
https://github.com/abossard/bossylights/issues/360.

## If you change this

- **Hits:** gate issues, road specs, check rules, proof, and problems that stop the next ticket.
- **Does not hit:** a worker's normal ticket branch by itself.

## Surfaces

| Surface | Role |
|---|---|
| Planner | review and write the next step |
| GitHub | hold gate findings |
| Owner | try the passed step |

## See

- Source: [orchestration.md](../../orchestration.md)
- Gate record: [gate-2.md](../../../history/gate-2.md)
