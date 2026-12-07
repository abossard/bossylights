---
type: source
title: Repository evidence coverage
description: Records the tracked sources for the process that feed the map.
accuracy: 98
accuracy_basis: The reviewer read each live source, with explicit samples in history and long research.
confidence: 96
confidence_basis: Historical plans and research use full inventories, targeted reads, and explicit sample limits.
source_commit: b359170f572cbece57a5c6607d1727e87b05f898
captured_at: 2026-12-07
status: verified
---

# Repository evidence coverage

The repository review covers the tracked process sources from commit
`f301b43316eea52157fef844f74516894a6a0a72`.
The skill install adds its thirteenth lock entry at
`b359170f572cbece57a5c6607d1727e87b05f898`.
The review did not use the product map as evidence.

## Coverage

| Area | Count or scope | Read |
|---|---|---|
| Entry files at the root | `AGENTS.md`, `CLAUDE.md`, `.github/copilot-instructions.md` | all files |
| Agent manuals | 10 files in `docs/agents/` | all files |
| Local skills | 9 live skills | all skill files |
| Pinned skills | 12 at the base, 13 after skill install | all skill files and key ICM references |
| Claude config | checker file and settings file | all files |
| Crew scripts | 14 files in `scripts/agents/` | 13 full, one large test sampled |
| Checks and gates | 11 `check-*.mjs` files and core modules | all files |
| CI and build config | 4 workflows and build, lint, test configs | all files |
| Process plans | 43 plan files | all headers, 10 process plans in full |
| History | 9 history files | 7 full, 2 product histories sampled |
| Core product context | root docs and selected design docs | all root docs, selected process links |
| Planning research | research and draft skill files | targeted process and decision files |

## Durable source order

Use this order when sources disagree.

1. Current code that enforces the behaviour.
2. Current `AGENTS.md` or a standing file in `docs/agents/`.
3. The live local skill or command that the crew runs.
4. A current issue that the owner or planner approved.
5. A closed issue, plan, or history file as evidence only.

## Excluded from cards

| Source | Treatment |
|---|---|
| Product code and design specs | cite only from a process card |
| Completed ticket plans | cite only to explain a later rule |
| Product histories | cite only for step gates and superseded states |
| Draft skills in `research/` | mark as ghost or leftover |
| Fixtures, mockups, and test cases | cite only as proof or lint evidence |

## Gaps

The review sampled product histories and long research documents.
The live process facts still came from the current owners, commands, checks, and skills.
The issue report is a separate source note.

## See

- `AGENTS.md:1-66`
- `docs/agents/orchestration.md:1-66`
- `scripts/check-skills.mjs:1-68`
- `package.json:17-35`
