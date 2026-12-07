---
type: process
title: Plan and review
description: Turns ticket scope into one approved seven-part plan.
status: verified
consumes: [../objects/ticket-and-land/ticket-plan.md, ../objects/rules-and-skills/coding-rules.md]
produces: [../objects/ticket-and-land/ticket-plan.md]
universe: live
entity: .agents/skills/ticket-plan/SKILL.md
accuracy: 100
accuracy_basis: The plan skill, examples, checker route, and process issues were read.
confidence: 96
confidence_basis: The plan shape is stable, while the latest reviewer harness differs.
source_commit: f301b43316eea52157fef844f74516894a6a0a72
captured_at: 2026-12-07
---

# Plan and review

This process approves the plan before work starts on product code.

## Input → Movement → Output

The input is the ticket scope and its current design floor.
The movement writes the seven plan parts and names every check.
The output is the approved plan commit.

## Why this shape

The first check controls state and module edges before code increases the cost.
The reviewer tests the plan without trusting a future implementation report.

## Steps

1. Write the parts in delivery order.
2. Write a table for each state transition.
3. Write expected answers from outside sources.
4. Name every file and allowed edge.
5. Write the output bytes that the test will check.
6. List the requirement rows and the stopping check.
7. Push the exact plan commit and request approval for the plan.

Citations: `.agents/skills/ticket-plan/SKILL.md:8-46`,
`plans/472.md:1-129`,
https://github.com/abossard/bossylights/issues/472,
https://github.com/abossard/bossylights/issues/607,
https://github.com/abossard/bossylights/issues/631.

## If you change this

- **Hits:** plan cards, reviewer brief, build tests, and verify row checks.
- **Does not hit:** the GitHub issue title unless the owner changes scope.

## Surfaces

| Surface | Role |
|---|---|
| Worker | write |
| Planner | approve or list gaps |
| Reviewer | explain back the plan |

## See

- Objects: [ticket-plan](../objects/ticket-and-land/ticket-plan.md)
- Skill: [ticket-plan](../../../../.agents/skills/ticket-plan/SKILL.md)
