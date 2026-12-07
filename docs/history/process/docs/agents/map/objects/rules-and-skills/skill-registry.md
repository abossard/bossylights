---
type: object
title: Skill registry
description: Owns pinned copies of skills, their links, hashes, and licences.
cluster: rules-and-skills
universe: live
status: verified
entity: skills-lock.json
accuracy: 100
accuracy_basis: The lock, copied skill, symlink, licence record, and check were inspected.
confidence: 100
confidence_basis: The skill check passes for every lock entry.
source_commit: b359170f572cbece57a5c6607d1727e87b05f898
captured_at: 2026-12-07
---

# Skill registry

`skills-lock.json` pins each external skill source.
`.agents/skills/` holds the pinned copy.
`.claude/skills/` links to that copy.

## Why this shape

The lock gives every agent the same skill bytes.
It detects edits, missing links, incomplete pins, and missing licences.

## Shape

- External sources carry a full 40-character ref.
- The copied folder matches `computedHash`.
- `.agents/LICENSE-<source>` matches the known licence hash.
- `icm-architect` uses the MIT licence and install mode `copy`.
- Local skills use the root index because the lock does not pin them.

Citations: `skills-lock.json:1-102`, `scripts/agents/skills.mjs:47-110`,
`scripts/check-skills.mjs:1-68`.

## Connected to

- **owns:** pinned skill bytes, links, and licence evidence.
- **owned-by:** the tool that packages skills and the repository check.
- **joins:** [entry-file](entry-file.md) and check suite.
- **looks-like-but-is-not:** `.claude/skills/`; that tree holds links, not source.

## If you change this

- **Hits:** the entry index, licence map, full verify reach, and skill tests.
- **Does not hit:** the map of architecture layers.

## Surfaces

| Surface | Role |
|---|---|
| `npm run skills:update` | update pinned sources |
| `scripts/check-skills.mjs` | enforce the lock |
| Agents | read the pinned copies |

## See

- Source: [skills-lock.json](../../../../../skills-lock.json)
- ICM skill: [SKILL.md](../../../../../.agents/skills/icm-architect/SKILL.md)
- Check: [check-skills.mjs](../../../../../scripts/check-skills.mjs)
