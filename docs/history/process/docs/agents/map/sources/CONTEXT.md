---
type: catalog
title: Evidence sources
description: Records complete repository and issue evidence coverage.
accuracy: 100
accuracy_basis: The source notes state the repository and issue boundaries plus conflicts.
confidence: 99
confidence_basis: The three reports name samples, exact counts, and remaining gaps.
---

# Evidence sources

This shelf records what the map read and what the map excluded.
It does not copy the source documents.

## Inputs

- Reference (every run): `../_meta/schema.md`

## Process

1. Read the report on repository coverage for tracked evidence.
2. Read the report on issue coverage for open and closed issues.
3. Read the conflict report before a disputed rule affects a change.
4. Follow a fact to the named source.

## Outputs

- `repository-coverage.md`
- `issue-coverage.md`
- `conflicts-and-questions.md`

## Check

Each report states totals, gaps, capture time, and the final source revision.
