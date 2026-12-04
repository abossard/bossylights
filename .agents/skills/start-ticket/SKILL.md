---
name: start-ticket
description: Use when you begin a Bossylights ticket - you got an issue number, a card, or "take the next ticket". Holds the board card, the worktree and branch, what to read first, and the UI gate (#102). Use it before you read code or write a plan.
---

# Start a ticket

`<N>` is the issue number. One ticket, one branch, one worktree.

1. **Card.** `id=$(tuios task ls --project . --json | jq -r '.tasks[] | select(.title|startswith("#<N> ")) | .id')`. No card: mail the lead (`-w lead`) and stop. Your lead started you with `--task`: you hold it already. Else `tuios task claim "$id" -s bossy-crew`. Then `tuios task stage "$id" plan`. Keep the stage true until the end: `plan`, `doing`, `verify`, `review`. Stuck: `tuios task block "$id" '<reason>'`.
2. **UI gate.** A product UI ticket starts only when the storyboard catalog has its controls approved (#102). Not approved: mail the lead and stop.
3. **Read.** The issue (`gh issue view <N> --comments`), its parent spec, your brief, `docs/coding.md`, the docs that the brief names. Nothing else. Check each `file:line` that the issue cites against the code: write what no longer holds into your plan.
4. **Lane.** Read the row of `#<N>` in `research/planning/lanes.md`: its files, what must merge first. A ticket in "Lands after" is still open: mail the lead, take the next ticket.
5. **Design.** `research/planning/<N>-design.md` exists: it is the floor of your plan.
6. **Worktree.** From the main checkout: `git fetch origin && git worktree add -b wip/<N> ../wip-<N> origin/main`, then `npm ci` in `../wip-<N>`. Never write in the main checkout.
7. **Old work.** `gh pr list --state open --search "<N>"`: an older attempt can hold useful code. Read it, never push to its branch.

`scripts/agents/board-watch` keeps cards, issues and `board:<stage>` labels in step. No card, no work.

Before a broad source search, use [Repowise](../use-repowise/SKILL.md) to find the code that owns the behavior. Check the cited path at your ticket commit.

Next: a change of behaviour or of a module edge goes to `ticket-plan`. A test, CI or doc fix goes to `build-and-test`.
