---
name: hand-over
description: Use when you stop work on a Bossylights ticket or role - the ticket is done, your context reaches 30%, or you stop for any other reason - and when you take over from a hand-over. Holds the form of the hand-over comment, the card, the mail to the lead and the first check of the next agent.
---

# Hand-over

A worker and the lead write one at 30% context, and a worker writes one at the end of its ticket. Push first: the hand-over names a commit that is on the remote. Write it with `public-text`.

| Section | What goes in |
|---|---|
| State | branch, last pushed commit, its last `npm run verify`: green, or the names of the red tests |
| Done | each finished box or slice with its commit or pull request |
| Next | the very next step, then the rest in order |
| Decisions | what was decided, each with its source: plan section, issue comment, mail id. An owner answer counts only from the decisions page or mail marked `verified_human` |
| Read so you need not | "read X: conclusion Y", one line each |
| Pitfalls | what cost time, what not to try again |
| Not checked | what you believe but did not check |

If a [Repowise](../use-repowise/SKILL.md) result helps the next builder, name the query, the indexed commit and the path that you checked at the ticket commit.

## A worker

1. Push the branch.
2. Post the hand-over as a comment on the issue.
3. Update your `crew/STATUS-<you>.md` if your brief names one.
4. Release the card: `tuios task release "$id"`. A finished ticket: `tuios task done "$id"`.
5. Mail the lead one line: `tuios send-agent-message -s bossy-crew -w lead --from "$TUIOS_PANE_ID" '<you>: hand-over #<N>, <commit>'`.
6. Stop. A chat answer reaches nobody.

## The lead

1. Post the hand-over as a comment on #147.
2. `tuios set-window -w "$TUIOS_PANE_ID" --name lead-old`.
3. Start the next lead: `--name lead --cwd <main checkout>`. Prompt: "You are the lead. Your pane is already named lead: never rename it. Read docs/agents/lead.md and do it. You take over from a lead that handed over on issue 147."
4. Mail the planner the pane id of the new lead.
5. `tuios set-agent-state done -m 'handed over'`, and stop.

## You take over

Read the hand-over, the brief, the plan and `git diff origin/main...HEAD --stat`, not the docs. First act: `git log -1` matches the hand-over. If not, mail the lead before any work.
