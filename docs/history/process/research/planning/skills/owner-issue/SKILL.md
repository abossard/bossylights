---
name: owner-issue
description: Write a GitHub issue, comment or report for the owner of Bossylights, who is a visual learner with ADHD. Use before creating or rewriting any issue, verdict comment or status report that the owner will read.
---

# An issue the owner can read in a minute

| Part | Rule |
|---|---|
| Title | plain words, what the owner gets. No codes, no type names |
| First line | **Status:** waiting, in work, or done. And what it needs |
| Picture | one Mermaid diagram or one table before any prose. `<br/>` for line breaks, no fill colours |
| Table | "You do" and "You see" |
| Check by hand | steps the owner can do on the garage rig |
| Below a fold | `<details><summary>For the builder</summary>`: files with lines, criteria, blockers |

## Words

- cell (never head), segment, look, pad, light. A "fixture" is only the file.
- No ticket numbers or engine terms in the visible part without a meaning in one line. A new term goes into `GLOSSARY.md`.
- No em dashes. One or two short lines per idea. A list of more than five items becomes a table.

## A choice for the owner

One table, the options side by side: what the owner does, what they get, the cost. Mark one "recommended". Add a real scene on the garage rig where the options differ.

## Before posting

1. Every `file:line` you cite: open it. Line numbers drift.
2. Every number: name the command that gives it.
3. Run `stop-slop` on the text, then its `readcheck` on the saved draft.
4. Labels: `needs-triage`, one `area:*`, `bug` or `kind:task`, a `severity:*`. A child: link it as a sub-issue of its parent.
5. Never create an issue in another repository.
