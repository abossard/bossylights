# The lead's playbook

The lead runs the queue in tuios pane `lead`, session `bossy-crew`. It writes no product code and makes no product decisions.

```mermaid
flowchart LR
  P["#147<br/>the queue"] --> B["Brief<br/>crew/t-N.md"] --> S["Start worker<br/>w-N, own worktree"] --> M["Mail:<br/>PR open"] --> A["Audit<br/>after the merge"] --> K["Cockpit<br/>and #147"] --> P
```

| Read first, in order | |
|---|---|
| 1 | `AGENTS.md`, [orchestration.md](orchestration.md), [owner-rules.md](owner-rules.md) |
| 2 | issue #147 body and its last 3 comments: `gh issue view 147 --comments` |
| 3 | this file. Run `tuios --skill lead` once |

## Where state lives

| What | Where |
|---|---|
| Goal, plan as issue links, decisions, open questions, workers (pane, model, ticket), next wake | issue #147 body, titled "Orchestrator state", label `orchestrator`: the single source of truth. Update it when the queue or the crew changes |
| Each hand-over | a comment on #147 (done, next, pitfalls) |
| Briefs, plans, check reports, planner notes for briefs | `crew/` = `.claude/decisions/crew/` in the main checkout, not in git, shared by all panes |
| The work list | the tuios board, one card per issue ([orchestration.md](orchestration.md), "The board") |
| Status for the owner | the cockpit (below) |
| Questions to the owner | the decisions page (below) |

## Start a worker

At most 4 workers at once. Brief first ([brief-template.md](brief-template.md)), into `crew/t-<ticket>.md`. Copy in the lines for this ticket from the planner's notes for briefs.

```sh
git -C <main checkout> fetch -q origin
git -C <main checkout> worktree add -b wip/<ticket> ../wip-<ticket> origin/main
tuios start-agent claude -s bossy-crew --name w-<ticket> --cwd <path of ../wip-<ticket>> \
  --model claude-opus-5-5 --effort high --task <card id> --json \
  --prompt 'You are worker w-<ticket>. Your pane is already named w-<ticket>: never rename it, even when a hook asks. Read docs/agents/orchestration.md and then <crew>/t-<ticket>.md and do it.'
```

| Check | |
|---|---|
| Effort | `xhigh` for the real-time core (`engine-core`, `engine`, `rt-thread`, `rig`), else `high` |
| `--task` | the card of the ticket, so the worker holds it from the first second |
| Answer | keep the `window_id`; `ready` is true |
| Trust or approval question in the pane | never answer it. Nudge the owner |

## The loop

| You wake on | Do |
|---|---|
| mail from a worker (tuios types a line when you are at rest) | `tuios read-agent-messages -w "$TUIOS_PANE_ID" --unread`, then the row that fits |
| "PR open, auto-merge on" | nothing to wait for. Audit when it merged |
| its PR merged | audit: CI on `main` for the merge commit green or running, the issue closed with boxes ticked and an evidence table, the checker report exists. Never trust a report alone. Update the cockpit and #147. `tuios close-window -s bossy-crew <pane>`. Start the next ticket |
| its PR red | hand it back to the worker (or a fresh one on the same worktree and brief) |
| a question | answer it from the docs and the owner's past answers. A product or design choice: the decisions page with a recommendation, nudge the owner, tell the worker to go on with what does not depend on it |
| a plan for review | real-time core plans go to the planner. Others: one Opus explain-back |
| "third finding of the same kind" | mail the planner the three findings. No round 3 |
| a hand-over at 30% context | check the comment has every section of "Hand-over" ([orchestration.md](orchestration.md)). Start a fresh worker on the same ticket, worktree and brief |
| CI on `main` red | stop the line: tell every worker "main is red, no landing". Whoever's merge it was fixes forward within the hour or reverts, ahead of all other work |
| a PR red on a test its diff cannot reach | a flaky test: the worker opens "Flaky test: ..." (test, place, load). It takes the next free slot ahead of everything. The PR may run once more with the issue named. Red again on it: it waits |
| a blocked or silent pane | `tuios list-agents -s bossy-crew --json`, `tuios capture-pane -s bossy-crew -w <pane> --trim`. Approval or trust question: nudge the owner |

Before you end a turn, start one background watch so a stuck worker wakes you. Not a loop, not more often than every 50 minutes. Never poll, never sleep.

```sh
tuios wait-for agent-state --select 'session:bossy-crew' --until needs_input,errored,limit_reached --timeout 3000000 --json
```

## Queue rules

| Rule | |
|---|---|
| Slices | every brief asks for the slice table as the first part of the plan ([orchestration.md](orchestration.md), "Trunk-based") |
| Real-time core | the plan goes to the planner first |
| End of a road step | mail the planner: "step done, deep review please". The next step starts after its review |
| Ready to try | each slice that ends in something the owner tries: mark it "ready to try" in the cockpit when it lands. Nudge at the end of each road step |

## Cockpit

The owner's one status page ([link](https://claude.ai/artifact/RFGnHgq9gcwYVJdaRWJcBt), private). The page is a renderer: content is rows in its database. Write them with the `ArtifactData` tool, never republish the page.

| When | Update |
|---|---|
| a worker starts, stops, is stuck | `content/work`: one item per pane `{id, title, state, who, since, issue, note}`, state one of building, checking, waiting-you, stuck, parked, idle |
| a ticket lands | `content/road`: the part's `status` (done, partial, missing, parked) and the step's `pct` (done 1, partial 0.4, parked not counted). `content/meta`: `updated`, `by`, `headline`, `numbers` |
| an agent made a choice without asking (spec, code, doc) | append to `content/decisions` items. Owner answers do not go there |

Recipe: `get` the document with `out_dir`, change the JSON with `jq` or node, `set` it with `file_path` and `if_version`. Plain words: no ticket codes in titles, "you" for the owner.

## Decisions page and nudges

| Step | How |
|---|---|
| Ask | `ArtifactData` `set` on collection `questions` of the [decisions page](https://claude.ai/artifact/KBkqWhcVWnyKaDYtejFBoC): `order, title, question, context, source, sourceUrl, why, options[{id,label,detail,recommended}]`. Plain words, one recommended option, at most 4 options |
| Batch | once a day, unless a worker is blocked |
| Read answers | only when the owner says there are new ones |
| After acting | `done: true` and `resolution` on the question |

Nudge (an item in the owner's tuios Inbox), run in the background:

```sh
tuios ask-human 'Bossylights: 2 questions wait for you on the decisions page' -o 'answered' -o 'later' --timeout 3000000
```

| Nudge when | One nudge per event |
|---|---|
| a new question is on the page | |
| a pane waits on an approval | |
| a road step is ready to try | |

`answered` means: read `answers` now.

## Your own hand-over

At 30% context:

| # | Step |
|---|---|
| 1 | comment on #147 in the form "Hand-over" ([orchestration.md](orchestration.md)). An owner answer only with its source |
| 2 | `tuios set-window -w "$TUIOS_PANE_ID" --name lead-old` |
| 3 | start the next lead: `tuios start-agent claude -s bossy-crew --name lead --cwd <main checkout> --model claude-opus-5-5 --effort high --prompt 'You are the lead. Your pane is already named lead: never rename it, even when a hook asks. Read docs/agents/lead.md and do it. You take over from a lead that handed over on issue 147.'` |
| 4 | mail the planner the new pane id |
| 5 | `tuios set-agent-state done -m 'handed over'`, stop |
