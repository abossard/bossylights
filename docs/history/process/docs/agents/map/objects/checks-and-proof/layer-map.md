---
type: object
title: Layer map
description: Owns the allowed code dependencies between repository layers.
cluster: checks-and-proof
universe: live
status: verified
entity: scripts/layers.mjs
accuracy: 100
accuracy_basis: The allowed-edge map, checker, tests, and lint owners were read.
confidence: 100
confidence_basis: Code and test sources agree on the edge list.
source_commit: f301b43316eea52157fef844f74516894a6a0a72
captured_at: 2026-12-07
---

# Layer map

`scripts/layers.mjs` names the allowed imports between code layers.
A new crate or UI file enters the map before it enters the product.

## Why this shape

One table keeps architecture dependencies explicit.
It prevents deep modules from leaking details through callers.

## Shape

- `engine-core` depends on no standard or allocation layer.
- The engine owns product state.
- UI views read state and send commands.
- Each output adapter sits above the one channel space.
- `scripts/check-layers.mjs` checks the map.

Citations: `scripts/layers.mjs:18-66`,
`docs/coding.md:84-108`,
`Cargo.toml:14-21`,
`ui/.oxlintrc.json:1-69`,
https://github.com/abossard/bossylights/issues/126,
https://github.com/abossard/bossylights/issues/267.

## Connected to

- **owns:** allowed import edges.
- **owned-by:** the architecture rules.
- **joins:** coding rules, check suite, mutation map, and scorecard.
- **looks-like-but-is-not:** the map of work areas for tickets; it controls code, not tickets.

## If you change this

- **Hits:** layer checks, ticket plans, scorecard lists, and mutation scope.
- **Does not hit:** IDs for proof rows.

## Surfaces

| Surface | Role |
|---|---|
| Builders | add and use edges |
| `check-layers.mjs` | refuse a bad edge |
| Planner | review a new module |

## See

- Source: [layers.mjs](../../../../../scripts/layers.mjs)
- Rules: [coding.md](../../../../coding.md)
