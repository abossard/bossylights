---
type: object
title: Mutation gate
description: Owns diff mutation checks and nightly mutation scores.
cluster: checks-and-proof
universe: live
status: verified
entity: .github/workflows/mutants-diff.yml
accuracy: 98
accuracy_basis: Workflows, runner scripts, config, tests, and mutation issues were read.
confidence: 97
confidence_basis: Open issues track feature and pin gaps without changing the live workflow.
source_commit: f301b43316eea52157fef844f74516894a6a0a72
captured_at: 2026-12-07
---

# Mutation gate

`mutants-diff.yml` runs mutation checks on every pull request.
The required check name is `mutants`.

## Why this shape

A normal pass can miss a test that does not observe the target.
A caught mutant proves that a change can make the test fail.

## Shape

- Source diffs run `--in-diff` mutants first.
- If direct mutants are all unviable, coverage selects at most 12 functions.
- Exact inherited misses receive no blame.
- A zero-caught result fails.
- A change to the workflow runs the smoke test for mutations.
- A nightly workflow scores the calculation crates.

Citations: `.github/workflows/mutants-diff.yml:1-118`,
`scripts/mutation-run.mjs:89-120`,
`.cargo/mutants.toml:1-68`,
https://github.com/abossard/bossylights/issues/272,
https://github.com/abossard/bossylights/issues/369,
https://github.com/abossard/bossylights/issues/420.

## Connected to

- **owns:** mutation evidence for a diff and nightly score.
- **owned-by:** GitHub Actions.
- **joins:** verify record, layer map, review, and branch protection.
- **looks-like-but-is-not:** a local test; CI owns the required result.

## If you change this

- **Hits:** branch protection, mutation scripts, tests, and the check duration.
- **Does not hit:** the local verify record.

## Surfaces

| Surface | Role |
|---|---|
| Pull request | run |
| Nightly workflow | score |
| Planner | triage useful misses |

## See

- Source: [mutants-diff.yml](../../../../../.github/workflows/mutants-diff.yml)
- Closure evidence: https://github.com/abossard/bossylights/issues/369
