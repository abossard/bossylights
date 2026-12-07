---
type: object
title: Verify record
description: Owns the immutable record for a verified Git tree.
cluster: ticket-and-land
universe: live
status: verified
entity: <git-common-dir>/bossylights-verified/<tree>.json
accuracy: 100
accuracy_basis: The code for verify and merge, tests, and related issue history were read.
confidence: 99
confidence_basis: The exact tree and disjoint-reach trust path have direct tests.
source_commit: f301b43316eea52157fef844f74516894a6a0a72
captured_at: 2026-12-07
---

# Verify record

The record for verify stores a pass for one exact Git tree.
It lives outside every checkout.

## Why this shape

The record connects proof to exact bytes.
It prevents the merge command from trusting a nearby or older tree.

## Shape

- The record names the tree, suites, reach, and crates.
- `npm run verify -- <sha>` runs the reached suites.
- A failed run removes the record.
- The merge command can trust a tip record after an untouched main-tree move.

Citations: `scripts/verify-run.mjs:1-97`,
`scripts/verify.mjs:197-214`,
`scripts/land.mjs:40-48`,
https://github.com/abossard/bossylights/issues/315,
https://github.com/abossard/bossylights/issues/335,
https://github.com/abossard/bossylights/issues/608,
https://github.com/abossard/bossylights/issues/616.

## Connected to

- **owns:** the pass state for one exact tree.
- **owned-by:** `scripts/verify.mjs`.
- **joins:** branch, merge command, reach map, and mutation gate.
- **looks-like-but-is-not:** a CI run; the record comes from local verify.

## If you change this

- **Hits:** `npm run land`, tests for verify, mutation triggers, and checkout reuse.
- **Does not hit:** GitHub branch protection.

## Surfaces

| Surface | Role |
|---|---|
| `npm run verify` | write |
| `npm run land` | read and refuse |
| Reviewer | cite the exact SHA |

## See

- Command: [verify-run.mjs](../../../../../scripts/verify-run.mjs)
- Contract: [verify.mjs](../../../../../scripts/verify.mjs)
- Trust rule: https://github.com/abossard/bossylights/issues/616
