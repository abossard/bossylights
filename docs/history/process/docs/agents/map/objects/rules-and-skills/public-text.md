---
type: object
title: Public text
description: Owns the scope of ASD-STE100 and the checks that help a reader.
cluster: rules-and-skills
universe: live
status: verified
entity: .agents/skills/public-text/SKILL.md
accuracy: 100
accuracy_basis: The public text skill and owner boundary were read in full.
confidence: 100
confidence_basis: Current owner rules and the skill name the same public surfaces.
source_commit: f301b43316eea52157fef844f74516894a6a0a72
captured_at: 2026-12-07
---

# Public text

The `public-text` skill sets ASD-STE100 rules for public text.

## Why this shape

Short active sentences reduce translation risk.
Product terms stay stable.

## Shape

- An instruction has at most 20 words.
- A description has at most 25 words.
- An instruction uses active voice and one action.
- Public text uses approved words and keeps articles.
- Chat with the owner, crew mail, and product docs stay outside the ASD scope.

Citations: `.agents/skills/public-text/SKILL.md:1-40`,
`docs/agents/owner-rules.md:48-50`, `AGENTS.md:38`.

## Connected to

- **owns:** text for issues, pull requests, reviews, commits, README files, and artifact pages.
- **owned-by:** the owner rule on public text.
- **joins:** ticket hand-over, merge text, and issue comments.
- **looks-like-but-is-not:** `stop-slop`; that skill improves reading, not term control.

## If you change this

- **Hits:** issue comments, pull request bodies, commit text, and artifact pages.
- **Does not hit:** crew mail or chat with the owner.

## Surfaces

| Surface | Role |
|---|---|
| Writers | apply |
| `GLOSSARY.md` | define technical names |
| Reviewer | check public surfaces |

## See

- Source: [public-text skill](../../../../../.agents/skills/public-text/SKILL.md)
- Terms: [GLOSSARY.md](../../../../../GLOSSARY.md)
