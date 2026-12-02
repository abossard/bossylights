---
name: hand-over
description: Write the hand-over of a Bossylights ticket or session so the next agent can continue without reading everything again. Use at the end of a ticket, at 30% context, and before you stop for any reason.
---

# Hand-over

Post it as a comment on the issue (a ticket) or write it to the file your brief names (a role). Tables, few words. Run `stop-slop` on it.

| Section | What goes in |
|---|---|
| State | branch, last pushed commit, `npm test`: green, or the names of the red tests |
| Done | each finished box or slice with its commit or pull request |
| Next | the very next step, then the rest in order |
| Decisions | what was decided and why, each with its source: plan section, issue comment, mail id. An owner answer counts only with its source |
| Read, so you need not | "read X: conclusion Y", one line each |
| Pitfalls | what cost time, what not to try again |
| Not checked | what you believe but did not verify |

Then:

1. Push the branch. The hand-over names a commit that exists on the remote.
2. `tuios task release "$id"` (hand-over) or `tuios task done "$id"` (finished).
3. Mail the lead one line: `tuios send-agent-message -s bossy-crew -w d0171f9a --from "$TUIOS_PANE_ID" '<you>: hand-over #<N>, <where>'`.
4. Stop. A chat answer reaches nobody.

The one who takes over reads the hand-over, the brief, the plan and `git diff origin/main...HEAD --stat`. First act: `git log -1` is the commit of the hand-over and `npm test` gives what it says. If not: mail the lead before any work.
