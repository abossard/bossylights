---
type: object
title: Functional verifier
description: Separates current functional verification from the leftover code checker.
cluster: crew-and-board
universe: live
status: verified
entity: .claude/agents/checker.md
accuracy: 95
accuracy_basis: Current issue decisions control verification, while the old code checker remains in the tree.
confidence: 95
confidence_basis: The boundary is explicit, but repository text still uses the old checker name.
source_commit: f301b43316eea52157fef844f74516894a6a0a72
captured_at: 2026-12-07
---

# Functional verifier

Current verification is functional and user-facing.
The verifier does not read source code or a diff.
`.claude/agents/checker.md` and its code-reading path are leftover.

## Why this shape

Functional verification tests what a person or controller sees and sends.
A separate code review may test implementation detail, but it is not verification.

## Shape

| Check | Reads or uses | Returns |
|---|---|---|
| Functional verification | product, external expected answers, bytes, screens | a user or wire observation |
| Separate code review | one commit, diff, and failure list | a numbered code finding |

Citations: `.claude/agents/checker.md:1-14`,
`docs/agents/failure-list.md:1-41`,
`.agents/skills/verify-working-software/SKILL.md:1-20`,
https://github.com/abossard/bossylights/issues/631,
https://github.com/abossard/bossylights/issues/631#issuecomment-7393742252,
https://github.com/abossard/bossylights/issues/632.

## Connected to

- **owns:** the independent functional run.
- **owned-by:** the lead's verify gate.
- **joins:** verify record, failure list, and verification kit.
- **looks-like-but-is-not:** a combined code and functional reviewer.

## If you change this

- **Hits:** verify and merge process, failure list, and review prompts.
- **Does not hit:** the update loop of the product.

## Surfaces

| Surface | Role |
|---|---|
| Functional verifier | use the product |
| Optional code reviewer | inspect code outside the verification gate |
| Builder | fix evidence-backed findings |

## See

- Code source: [checker.md](../../../../../.claude/agents/checker.md)
- Functional source: https://github.com/abossard/bossylights/issues/632
