---
type: object
title: Entry file
description: Owns the short route at the repository root and the standing rules.
cluster: rules-and-skills
universe: live
status: verified
entity: AGENTS.md
accuracy: 100
accuracy_basis: The root file and both pointer files were read in full.
confidence: 100
confidence_basis: A repository check enforces the word limit and links.
source_commit: f301b43316eea52157fef844f74516894a6a0a72
captured_at: 2026-12-07
---

# Entry file

`AGENTS.md` is the repository entry file.
`CLAUDE.md` and `.github/copilot-instructions.md` point to it.

## Why this shape

The entry file at the root gives every agent the same first route.
The file limit moves detail into owned documents.

## Shape

- The rule list has one row for each standing rule.
- The skill table routes local skills.
- The lower table routes deeper agent documents.

Citations: `AGENTS.md:1-66`, `CLAUDE.md:1`,
`.github/copilot-instructions.md:1-3`.

## Connected to

- **owns:** the first routing table and the standing rule summary.
- **owned-by:** the repository.
- **joins:** [rule-ledger](rule-ledger.md) and [skill-registry](skill-registry.md).
- **looks-like-but-is-not:** `README.md`; the file at the root routes agents.

## If you change this

- **Hits:** the rule ledger, the skill check, the proof page, and the word limit.
- **Does not hit:** the map of layers or the mutation gate.

## Surfaces

| Surface | Role |
|---|---|
| Agents | read |
| Owner and planner | approve rule changes |
| `scripts/check-skills.mjs` | enforce form |
| `scripts/check-rules.mjs` | enforce rule parity |

## See

- Source: [AGENTS.md](../../../../../AGENTS.md)
- Checks: `scripts/agents/skills.mjs:10-11`,
  `scripts/agents/skills.mjs:143-152`
