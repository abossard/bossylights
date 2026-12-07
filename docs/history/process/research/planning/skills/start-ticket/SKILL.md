---
name: start-ticket
description: Start work on one Bossylights ticket the way the crew does it: card, branch, worktree, lane check. Use as the first step of every ticket, before reading code or writing a plan.
---

# Start a ticket

`<N>` is the issue number.

1. **Card.** `id=$(tuios task ls --project . --json | jq -r '.tasks[] | select(.title|startswith("#<N> ")) | .id')`. No card: mail the lead, stop. Else `tuios task claim "$id" -s bossy-crew` and `tuios task stage "$id" plan`.
2. **Lane.** Read the row of `#<N>` in `research/planning/lanes.md`: the files it changes, what must land first, the note. Read "Hot files". If a ticket in "Lands after" is still open: mail the lead, take the next ticket of your queue.
3. **Design.** If `research/planning/<N>-design.md` exists, it is the floor of your plan. Read it now.
4. **Worktree.** From the main checkout: `git fetch origin && git worktree add -b wip/<N> ../wip-<N> origin/main`, then `npm ci` in `../wip-<N>`. Never write in the main checkout.
5. **Issue.** `gh issue view <N> --comments`. Check each cited `file:line` against the code: the review's line numbers are from before #392. Write what no longer holds into your plan.
6. **Old work.** `gh pr list --state open --search "<N>"`: an older attempt may hold useful code. Read it, never push to its branch.

Then: skill `ticket-plan` for a ticket that changes behaviour or a module edge. A test, CI or doc fix goes straight to the build.
