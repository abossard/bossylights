---
type: object
title: Repowise index
description: Owns the one local code index in the main checkout.
cluster: crew-and-board
universe: live
status: verified
entity: docs/agents/repowise.md
accuracy: 100
accuracy_basis: The Repowise guide, skill, and adoption issue were read.
confidence: 100
confidence_basis: The owner issue and repository guide name the same order.
source_commit: f301b43316eea52157fef844f74516894a6a0a72
captured_at: 2026-12-07
---

# Repowise index

Repowise owns one local code index in the main checkout.
Agents use it before a broad source search.

## Why this shape

The index gives fast leads for code, callers, decisions, and overlap.
The exact ticket commit stays the final source check.

## Shape

1. Query the main checkout index.
2. Record the indexed commit.
3. Open the cited file at the ticket commit.
4. Do not pass index results to a functional verifier.

Citations: `docs/agents/repowise.md:1-11`,
`.agents/skills/use-repowise/SKILL.md:8-42`,
https://github.com/abossard/bossylights/issues/637.

## Connected to

- **owns:** code search leads and local index state.
- **owned-by:** the main checkout.
- **joins:** ticket start, review, and worktrees.
- **looks-like-but-is-not:** product evidence; an index result is a lead.

## If you change this

- **Hits:** start ticket, code review, and main checkout tools.
- **Does not hit:** functional expected answers.

## Surfaces

| Surface | Role |
|---|---|
| Main checkout | host one index |
| Workers and reviewers | query |
| Functional verifier | do not use it |

## See

- Source: [repowise.md](../../../repowise.md)
- Skill: [use-repowise](../../../../../.agents/skills/use-repowise/SKILL.md)
- Adoption issue: https://github.com/abossard/bossylights/issues/637
