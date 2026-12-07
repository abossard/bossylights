---
type: catalog
title: Change effects
description: Routes a stated change to its first-order object and process effects.
accuracy: 98
accuracy_basis: Every route links to a filled card or a cited external consumer.
confidence: 97
confidence_basis: The routes are first-order, but external private paths cannot be scanned.
---

# Change effects

Use this index when you know what will change and need to know what else moves.

## Inputs

- Reference (every run): `../objects/`
- Reference (every run): `../processes/`

## Process

1. Find the changed object or process.
2. Open only the linked cards.
3. Treat the cards as first-order effects, not a full dependency graph.

## Outputs

- a route table from each common change to its first-order hits.

## Check

Each route agrees with the cited card.

## Repository changes

| If you change | Open these first-order cards | Accuracy | Confidence |
|---|---|---:|---:|
| `AGENTS.md` rules or prose | [entry-file](../objects/rules-and-skills/entry-file.md), [rule-ledger](../objects/rules-and-skills/rule-ledger.md), [skill-registry](../objects/rules-and-skills/skill-registry.md) | 99 | 99 |
| a skill or `skills-lock.json` | [skill-registry](../objects/rules-and-skills/skill-registry.md), [check-suite](../objects/checks-and-proof/check-suite.md), [verify-and-check](../processes/verify-and-check.md) | 99 | 99 |
| owner or crew rules | [owner-rules](../objects/rules-and-skills/owner-rules.md), [crew-roles](../objects/crew-and-board/crew-roles.md), [hand-over-and-watch](../processes/hand-over-and-watch.md) | 96 | 96 |
| crew scripts or pane names | [crew-watcher](../objects/crew-and-board/crew-watcher.md), [board-card](../objects/crew-and-board/board-card.md), [lead-playbook](../objects/crew-and-board/lead-playbook.md) | 97 | 97 |
| plan shape or plan review | [ticket-plan](../objects/ticket-and-land/ticket-plan.md), [plan-and-review](../processes/plan-and-review.md), [step-gate](../processes/step-gate.md) | 98 | 98 |
| branch or worktree state | [worktree-branch](../objects/ticket-and-land/worktree-branch.md), [verify-record](../objects/ticket-and-land/verify-record.md), [approve-and-land](../processes/approve-and-land.md) | 96 | 94 |
| verify reach or verify JSON | [verify-record](../objects/ticket-and-land/verify-record.md), [mutation-gate](../objects/checks-and-proof/mutation-gate.md), [approve-and-land](../processes/approve-and-land.md) | 99 | 99 |
| merge or pull request text | [approve-and-land](../processes/approve-and-land.md), [public-text](../objects/rules-and-skills/public-text.md), [proof-table](../objects/checks-and-proof/proof-table.md) | 98 | 98 |
| module edges or lint config | [layer-map](../objects/checks-and-proof/layer-map.md), [coding-rules](../objects/rules-and-skills/coding-rules.md), [build-and-test](../processes/build-and-test.md) | 99 | 99 |
| proof rows or test tags | [proof-table](../objects/checks-and-proof/proof-table.md), [check-suite](../objects/checks-and-proof/check-suite.md), [owner-trials](../objects/checks-and-proof/owner-trials.md) | 98 | 97 |
| real-app verification | [night-kit](../objects/checks-and-proof/night-kit.md), [engine-slot](../objects/checks-and-proof/engine-slot.md), [checker-agent](../objects/crew-and-board/checker-agent.md) | 96 | 95 |
| issue labels or board stages | [issue-tracker-map](../objects/ticket-and-land/issue-tracker-map.md), [board-card](../objects/crew-and-board/board-card.md), [start-ticket](../processes/start-ticket.md) | 99 | 99 |

## External inbound consumers

| Consumer outside Git | Path that it consumes | Accuracy | Confidence |
|---|---|---:|---:|
| tuios start hook | `scripts/agents/board-context` | 100 | 98 |
| untracked crew folder | `crew/t-*.md`, `crew/STATUS-*.md`, and reports | 100 | 90 |
| Repowise MCP index | the main checkout tree | 100 | 95 |
| shared verify records | `<git-common-dir>/bossylights-verified/` | 100 | 99 |
| `proof` branch page | `proof.json`, `seen-red.json`, README, and evidence | 100 | 99 |
| owner artifact pages | `proof-tab.json` and the artifact relay | 100 | 92 |
| GitHub branch protection | workflow job names and the `mutants` check | 100 | 95 |

An outside path is an evidence gap until the owner names it.
