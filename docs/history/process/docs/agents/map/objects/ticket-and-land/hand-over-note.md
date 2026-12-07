---
type: object
title: Hand-over note
description: Owns the durable state for a stopped or finished role.
cluster: ticket-and-land
universe: live
status: verified
entity: GitHub issue comment
accuracy: 95
accuracy_basis: The seven fields come from the skill, while harness limits need two current sources.
confidence: 95
confidence_basis: The 30 percent and 60 percent limits apply in different active harnesses.
source_commit: f301b43316eea52157fef844f74516894a6a0a72
captured_at: 2026-12-07
---

# Hand-over note

The hand-over is a public issue comment or a lead comment on issue 147.
It lets the next role continue from disk.

## Why this shape

The note records the branch, exact check, failure, and next action.
The lead must not infer this state from chat or a pane.

## Shape

1. **State:** the branch, commit, and last verify result.
2. **Done:** each completed part, commit, or pull request.
3. **Next:** the next step, then the later steps.
4. **Decisions:** each choice and its source.
5. **Read so you need not:** one conclusion for each source.
6. **Pitfalls:** what cost time or must not be repeated.
7. **Not checked:** what the person thinks but did not check.

Citations: `.agents/skills/hand-over/SKILL.md:8-41`,
`scripts/agents/crew-watch.mjs:176-260`,
https://github.com/abossard/bossylights/issues/614,
https://github.com/abossard/bossylights/issues/631.

## Connected to

- **owns:** the public hand-over state.
- **owned-by:** the role that stops.
- **joins:** board card, crew watcher, and issue tracker.
- **looks-like-but-is-not:** private pane history; the comment is durable.

## If you change this

- **Hits:** mail formats for the watcher, rules for issue size, and card release.
- **Does not hit:** the bytes in the verify record.

## Surfaces

| Surface | Role |
|---|---|
| Worker or lead | write |
| Next role | read |
| Crew watcher | report missing state |

## See

- Skill: [hand-over](../../../../../.agents/skills/hand-over/SKILL.md)
- Size rule: https://github.com/abossard/bossylights/issues/614
- Freehand limit: https://github.com/abossard/bossylights/issues/631
