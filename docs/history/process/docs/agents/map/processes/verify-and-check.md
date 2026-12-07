---
type: process
title: Verify and check
description: Proves one clean tree with local checks and independent verification.
status: verified
consumes: [../objects/ticket-and-land/worktree-branch.md, ../objects/ticket-and-land/ticket-plan.md, ../objects/checks-and-proof/check-suite.md, ../objects/checks-and-proof/night-kit.md]
produces: [../objects/ticket-and-land/verify-record.md]
universe: live
entity: .agents/skills/verify-branch/SKILL.md
accuracy: 95
accuracy_basis: The owner issue controls verification, while an old checker path remains in the repository.
confidence: 95
confidence_basis: Functional and code review have different gates, and the old route is marked.
source_commit: f301b43316eea52157fef844f74516894a6a0a72
captured_at: 2026-12-07
---

# Verify and check

This process proves one committed tree before it enters the merge queue.

## Input → Movement → Output

The input is a clean committed branch.
The movement runs reached checks and independent reviews.
The output is a tree-bound record and a dated verdict.

## Why this shape

Reach-scoped local proof keeps the check bounded.
Independent functional proof tests the product instead of the builder's story.

## Steps

1. Check every plan row.
2. Push the exact branch commit.
3. Run `npm run verify -- <sha>` with the repository resource policy.
4. Ask a clean Copilot verifier to run the `use`, `crew`, or `design` mode.
5. Do not give the functional verifier source files or a diff.
6. Fix cited findings for at most two rounds.
7. Treat an optional code review as separate from functional verification.
8. After two fix rounds, only rows 1 to 9 and 19 of the failure list can block.

Citations: `.agents/skills/verify-branch/SKILL.md:8-33`,
`scripts/verify-run.mjs:1-97`,
`docs/agents/failure-list.md:1-41`,
https://github.com/abossard/bossylights/issues/315,
https://github.com/abossard/bossylights/issues/616,
https://github.com/abossard/bossylights/issues/631,
https://github.com/abossard/bossylights/issues/631#issuecomment-7393742252,
https://github.com/abossard/bossylights/issues/632.

## If you change this

- **Hits:** verify records, functional verification, optional code review, and merge.
- **Does not hit:** the acceptance list for the issue unless a check finds a conflict.

## Surfaces

| Surface | Role |
|---|---|
| Builder | run and report |
| Functional verifier | use the product and record external evidence |
| Optional code reviewer | inspect code outside the verification gate |

## See

- Objects: [verify-record](../objects/ticket-and-land/verify-record.md)
- Skill: [verify-branch](../../../../.agents/skills/verify-branch/SKILL.md)
