---
type: process
title: Publish proof and trials
description: Publishes automated proof and records the owner's physical light runs.
status: verified
consumes: [../objects/checks-and-proof/proof-table.md, ../objects/checks-and-proof/owner-trials.md]
produces: [../objects/checks-and-proof/proof-table.md, ../objects/checks-and-proof/owner-trials.md]
universe: live
entity: .github/workflows/ci.yml
accuracy: 100
accuracy_basis: The team read proof workflows, scripts, the cockpit path, and rules for owner trials.
confidence: 97
confidence_basis: Automated publication is live, but trial authorship has one known gap.
source_commit: f301b43316eea52157fef844f74516894a6a0a72
captured_at: 2026-12-07
---

# Publish proof and trials

This process turns tests and owner runs into durable proof pages and records.

## Input → Movement → Output

The input is a test pass, planted break, or owner trial.
The movement packages a row, evidence files, and the source hash.
The output is an update on the proof branch or one trial in a pull request.

## Why this shape

The proof view stays reproducible after the original runner ends.
Owner evidence stays separate from automated test evidence.

## Steps

1. Parse rows for requirements and tags on tests.
2. Publish proof pages on each `main` update.
3. Run nightly output plants.
4. Record the red or green plant result.
5. Package `proof-tab.json` for the cockpit writer.
6. Record a real owner trial in one separate pull request.

Citations: `.github/workflows/ci.yml:65-132`,
`.github/workflows/proof-plants.yml:1-107`,
`scripts/proof-cockpit.mjs:1-69`,
`scripts/tried-run.mjs:1-73`,
https://github.com/abossard/bossylights/issues/499,
https://github.com/abossard/bossylights/issues/503.

## If you change this

- **Hits:** proof table, cockpit data, trial records, workflows, and check counts.
- **Does not hit:** local verify reach unless a script for proof changes.

## Surfaces

| Surface | Role |
|---|---|
| CI and nightly workflow | publish and plant |
| Lead or artifact session | send owner data |
| Owner | supply the owner's words |

## See

- Objects: [proof-table](../objects/checks-and-proof/proof-table.md)
- Evidence issue: https://github.com/abossard/bossylights/issues/499
