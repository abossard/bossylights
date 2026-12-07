---
type: object
title: Coding rules
description: Owns the eight rules for Rust code and TypeScript code.
cluster: rules-and-skills
universe: live
status: verified
entity: docs/coding.md
accuracy: 100
accuracy_basis: The eight-rule document and linked lint and test owners were read.
confidence: 98
confidence_basis: Several repository gaps remain explicit in the rule ledger.
source_commit: f301b43316eea52157fef844f74516894a6a0a72
captured_at: 2026-12-07
---

# Coding rules

`docs/coding.md` defines eight code rules for Rust and TypeScript.

## Why this shape

The rules keep calculations pure, boundaries deep, values valid, and tests useful.
The real-time thread gets stricter limits than the rest of the product.

## Shape

1. Keep data, calculations, and actions separate.
2. Move state in one direction.
3. Write state machines as types and one transition owner.
4. Hide detail in deep modules.
5. Parse values into types.
6. Make errors into states or impossible values.
7. Keep allocation, locks, blocking, logging, and outward calls off the tick thread.
8. Write tests as tables.

Citations: `docs/coding.md:3-169`.

## Connected to

- **owns:** the eight rules for writing code.
- **owned-by:** the product and the planner.
- **joins:** [rule-ledger](rule-ledger.md), layer map, and checks.
- **looks-like-but-is-not:** a style guide; these rules set design boundaries.

## If you change this

- **Hits:** code modules, lint config, table tests, and the verify process.
- **Does not hit:** public text rules unless the same fact is a root rule.

## Surfaces

| Surface | Role |
|---|---|
| Builders | apply |
| `scripts/check-layers.mjs` | check boundaries |
| Lint and tests | check local rule parts |
| Reviewer | examine the code change |

## See

- Source: [coding.md](../../../../coding.md)
- Tick-thread design: `docs/coding.md:120-149`
