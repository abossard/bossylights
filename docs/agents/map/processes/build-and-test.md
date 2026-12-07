---
type: process
title: Build and test
description: Builds one approved part with a failing test and an answer from outside the code.
status: verified
consumes: [../objects/ticket-and-land/ticket-plan.md, ../objects/rules-and-skills/coding-rules.md, ../objects/checks-and-proof/layer-map.md]
produces: [../objects/ticket-and-land/worktree-branch.md]
universe: live
entity: .agents/skills/build-and-test/SKILL.md
accuracy: 96
accuracy_basis: The build skill controls the order and the two different engine-slot paths.
confidence: 97
confidence_basis: Narrow test gaps remain open without changing the build order.
source_commit: f301b43316eea52157fef844f74516894a6a0a72
captured_at: 2026-12-07
---

# Build and test

This process turns one approved plan part into code and proof.

## Input → Movement → Output

The input is one approved part and one expected answer from outside the code.
The movement writes a failing table test, then the smallest code change.
The output is a green branch with visible bytes or user behaviour.

## Why this shape

The test proves the requested behaviour before implementation.
The expected answer does not come from the code that it tests.

## Steps

1. Write the failing table test.
2. Add a new crate or UI file to the layer map.
3. Keep calculations apart from actions.
4. Add the end-to-end test and requirement tag.
5. Run `cargo test` without an outer slot wrapper. Rust takes the slot itself.
6. Wrap a real-app Playwright suite in `engine-slot`.
7. Run the narrow test with `nice -n 15 env CARGO_BUILD_JOBS=4` when it is heavy.
8. Run the checks for the plan rows again.

Citations: `.agents/skills/build-and-test/SKILL.md:8-26`,
`docs/coding.md:7-169`,
https://github.com/abossard/bossylights/issues/256,
https://github.com/abossard/bossylights/issues/267,
https://github.com/abossard/bossylights/issues/300,
https://github.com/abossard/bossylights/issues/413.

## If you change this

- **Hits:** test tables, the layer map, rows for proof, the engine slot, and verify reach.
- **Does not hit:** public issue scope without an owner decision.

## Surfaces

| Surface | Role |
|---|---|
| Builder | change code and tests |
| Test runner | expose one failure |
| External source | supply the expected answer |

## See

- Objects: [coding-rules](../objects/rules-and-skills/coding-rules.md)
- Skill: [build-and-test](../../../../.agents/skills/build-and-test/SKILL.md)
