---
type: object
title: Proof table
description: Owns requirement rows, test tags, proof pages, and planted breaks.
cluster: checks-and-proof
universe: live
status: verified
entity: docs/plan/requirements.md
accuracy: 100
accuracy_basis: The requirement parser, checks, workflows, and proof issue were read.
confidence: 96
confidence_basis: The table is live, but old product text and one test-tag gap remain.
source_commit: f301b43316eea52157fef844f74516894a6a0a72
captured_at: 2026-12-07
---

# Proof table

`docs/plan/requirements.md` owns the requirement IDs.
Tests tag those IDs and proof scripts build the owner view.

## Why this shape

A product claim points to an outside requirement row and a real check.
A planted break proves that the check can fail for that claim.

## Shape

- Engine scenarios carry `// proves: <row>`.
- Playwright tests carry `@<row>`.
- `check-proof.mjs` rejects unknown rows.
- CI publishes `proof.json`, screenshots, and evidence to the `proof` branch.
- Nightly plants write `seen-red.json`.
- The cockpit reads a packaged `proof-tab.json`.

Citations: `scripts/proof.mjs:5-68`,
`scripts/check-proof.mjs:1-10`,
`.github/workflows/ci.yml:65-132`,
`.github/workflows/proof-plants.yml:1-107`,
https://github.com/abossard/bossylights/issues/300,
https://github.com/abossard/bossylights/issues/499.

## Connected to

- **owns:** requirement IDs and proof publication.
- **owned-by:** the planner and the checks.
- **joins:** mutation gate, night kit, owner trials, and entry rules.
- **looks-like-but-is-not:** a roadmap; the row is a tested requirement.

## If you change this

- **Hits:** tagged tests, proof checks, plants, CI publication, and cockpit data.
- **Does not hit:** mutation selection unless the changed file enters its reach.

## Surfaces

| Surface | Role |
|---|---|
| Tests | cite a row |
| CI | publish proof |
| Owner | read the proof table |

## See

- Source: [requirements.md](../../../../plan/requirements.md)
- Issue: https://github.com/abossard/bossylights/issues/499
