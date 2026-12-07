---
type: catalog
title: Bossylights process map
description: Routes agents to rules for the process and effects of a change.
accuracy: 100
accuracy_basis: The map structure was checked against the pinned ICM method.
confidence: 98
confidence_basis: The routes point to files in this map and in the repository.
---

# Bossylights process map

This map shows what owns each process rule, how each process runs, and what a change affects.
The repository and GitHub issues stay the sources of truth.

## Accuracy and confidence

Accuracy says how closely a claim matches its cited evidence.
Confidence says how complete and stable that evidence set is.
Each working folder and each note states both values.

## Names that collide

| In the map | Meaning |
|---|---|
| `crew/` | the private `.claude/decisions/crew/` folder |
| `checker` | the old code-reading role; it is separate from current verification |
| `land` | the technical command name for a merge into `main` |
| `slice` | an old word; public text uses `part` |
| `lane` | an old word; public text uses `work area` |

## Route by task

| If you need | Go to | Then stop at |
|---|---|---|
| a process rule or owner | [objects](objects/CONTEXT.md) | the cited object card |
| how work moves | [processes](processes/CONTEXT.md) | the cited process card |
| the effect of a change | [effects](effects/CONTEXT.md) | the named cards |
| the evidence set | [sources](sources/CONTEXT.md) | the coverage report |
| the schema | [_meta/schema.md](_meta/schema.md) | the fields that apply |
| map status | [CONTEXT.md](CONTEXT.md) | the status table |

## The rule

Open only the card that the route names.
Do not treat a map card as a second source of truth.
