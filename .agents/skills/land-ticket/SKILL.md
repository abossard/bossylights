---
name: land-ticket
description: Use when a verified Bossylights branch is ready to merge into main - "land it", the checker says MERGE, the planner approves. Holds the approval, the message file, npm run land, the issue comment, the mail to the lead, and what to do when land, CI or main is red.
---

# From a verified branch to a merged pull request

| # | Step | How |
|---|---|---|
| 1 | Message file | write it with `public-text`: what the owner gets. The planner reads it with the approval. Last line `(closes #<N>)` on the last slice only |
| 2 | Approval | the check of `verify-branch` says MERGE, and the message file is written. Then mail the planner: `tuios send-agent-message -s bossy-crew -w planner --from "$TUIOS_PANE_ID" '<you> #<N>: sha=<sha> verify=green checker=MERGE report=<path> message=<path>'`. Its approval is always last: the planner runs `npm run approve -- wip/<N> <sha> <message-file>` (#609). It refuses without `crew/reports/<N>-check.md` whose last verdict is MERGE. It approves the tree of `<sha>` and this message |
| 3 | Land | **from the main checkout**: `npm run land -- wip/<N> <message-file>`. It refuses without the verify record, the approval and the check report of the tree, and when the message differs from the approved one. Never `gh pr merge` by hand: a hook denies it in a pane. It refuses inside the worktree of the branch. It opens the pull request with auto-merge on and returns. Do not wait for CI |
| 4 | Issue | one comment line per slice. After the last slice: tick the boxes, post the evidence (what ran, numbers, the checker's verdict, what was not checked), close |
| 5 | Report | mail the lead (below), then `tuios set-agent-state done -m '<N>: PR #<n>, auto-merge on'`. Stop: do not wait for the merge |

## Mail

Short, the detail in a file it names. A chat answer reaches nobody. A slice's mail has every field of this line; `e2e_dmx` is yes or "none: " and why:

```sh
tuios send-agent-message -s bossy-crew -w lead --from "$TUIOS_PANE_ID" 'w-250: pr=#412 issue=250 slice=3/3 closed auto-merge=on mutants_missed=0 explained=2 checker=MERGE e2e_dmx=yes report=crew/reports/250-check.md'
```

## When it goes wrong

| You see | Do |
|---|---|
| `land`: "squashed onto origin/main is another tree" | `main` moved, and its change reaches what your verify ran, or your record is older than #616. Merge `origin/main` into the branch, push, verify again, ask for the approval of the new sha, then land. When main changed only what your verify did not reach, land trusts your record and the approval of your sha |
| `land`: "no approval" or "the land message differs" | ask the planner for `npm run approve` of this sha with this message. Never approve your own branch |
| GitHub | required: CI and `Mutants of a diff`. A newer push stops the older runs |
| A missed mutant fails the pull request | kill it with a test, or pin it with the reason (`#[mutants::skip]`, `.cargo/mutants.toml`). Push, verify, land again |
| A macOS job "not acquired by Runner" | GitHub capacity: `gh run rerun <id> --failed` |
| A red test that your diff cannot reach | open "Test not reliable: ..." (test, place, load) first, in the next free slot. One more run, with the issue named. Red again: it waits |
| `main` is red | the one whose merge turned it red: open "CI red on main: ...", correct it in a new pull request within the hour, or revert by pull request. Everyone else: no merge until `main` is green |
| The machine is slow | nothing. Load is normal: no wait, no retry, no higher limit |
