---
type: object
title: Planned process tools
description: Names tools for the process that issues propose but the branch does not contain.
cluster: process-gaps
universe: ghost
status: verified
entity: planned crew tools
accuracy: 98
accuracy_basis: The branch tree and each cited open proposal were compared.
confidence: 98
confidence_basis: No cited tool exists in the branch, but issue scope can still change.
source_commit: f301b43316eea52157fef844f74516894a6a0a72
captured_at: 2026-12-07
---

# Planned process tools

These tools are names and proposals.
They are not live commands.

## Why this shape

The map must prevent an agent from building a route against a file that does not exist.

## Shape

| Name | Scope | Evidence |
|---|---|---|
| `npm run approve` | gate with three records for approval | [#609](https://github.com/abossard/bossylights/issues/609) |
| `crew/report` refusal | refuse an absent or empty check report | [#610](https://github.com/abossard/bossylights/issues/610) |
| `crew-audit` | facts about a pull request merge | [#611](https://github.com/abossard/bossylights/issues/611) |
| Write for a cockpit decision | one write for an owner decision | [#613](https://github.com/abossard/bossylights/issues/613) |
| `crew-handover` | archive and size checks | [#614](https://github.com/abossard/bossylights/issues/614) |
| `verify` machine lock | one heavy verify at a time | [#615](https://github.com/abossard/bossylights/issues/615) |
| Claude Stop hook | stop with unread mail | [#617](https://github.com/abossard/bossylights/issues/617) |
| `.agents` text-only verify reach | avoid full code runs on skill text | [#625](https://github.com/abossard/bossylights/issues/625) |
| Phase 3 crew commands | Claude-specific cost, skills, and architect tools | [#618](https://github.com/abossard/bossylights/issues/618) to [#623](https://github.com/abossard/bossylights/issues/623) |
| `crew-start`, `crew-finish`, `crew-review` | start, clean, and review exact Freehand work | [#631](https://github.com/abossard/bossylights/issues/631) |
| `check-a-sha` and draft skills | proposed step skills | [#472](https://github.com/abossard/bossylights/issues/472) |

Citations: `package.json:1-50`,
`research/planning/skills-loading.md:20-39`.

## Connected to

- **owns:** no current command.
- **owned-by:** the cited open issues.
- **joins:** verify, merge, hand-over, and skill registry.
- **looks-like-but-is-not:** a live tool because its name appears in a plan.

## If you change this

- **Hits:** the cited issue and the object that will own the new tool.
- **Does not hit:** current commands until the tool is merged.

## Surfaces

| Surface | Role |
|---|---|
| Open issue | define proposal |
| Future ticket | implement after owner or planner approval |
| Agent | do not call as a live command |

## See

- Harness program: https://github.com/abossard/bossylights/issues/607
- Draft tools: [skills-loading.md](../../../../research/planning/skills-loading.md)
