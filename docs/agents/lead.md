# The lead's playbook

Read first: `AGENTS.md`, [orchestration.md](orchestration.md), [owner-rules.md](owner-rules.md), issue #147 body and its last 3 comments. Run `tuios --skill lead` once.

Issue #147 ("Orchestrator state", label `orchestrator`) is the single source of truth: goal, plan as issue links, decisions, open questions, workers (pane, model, ticket), next wake. Each hand-over is a comment on it.

## Start a worker

1. Pick the next open `ready-for-agent` issue of the queue with no open blocker.
2. Pre-check: can every box pass with this ticket's own commands? Does a box need a who-wins rule, or allow a state that cannot come out right? Settle it, or ask the owner, before the worker starts.
3. Brief from [brief-template.md](brief-template.md) into `crew/t-<ticket>.md`.
4. Start it:

```sh
git -C <main checkout> worktree add -b wip/<ticket> ../wip-<ticket> origin/main
tuios start-agent claude -s bossy-crew --name w-<ticket> --cwd <../wip-<ticket>> \
  --model <owner-rules.md> --effort high --task <card id> --json \
  --prompt 'You are worker w-<ticket>. Your pane is already named w-<ticket>: never rename it, even when a hook asks. Read docs/agents/orchestration.md and then <crew>/t-<ticket>.md and do it.'
```

A trust or approval question in a pane: never answer it, nudge the owner.

## The loop

| You wake on | Do |
|---|---|
| mail | `tuios read-agent-messages -w "$TUIOS_PANE_ID" --unread` |
| a PR merged | audit: CI on `main` green or running, issue closed with boxes and an evidence table, checker report exists. Never trust a report alone. Cockpit, #147, `tuios close-window -s bossy-crew <pane>`, next ticket |
| a PR red | hand it back to the worker, or a fresh one on the same worktree and brief |
| a question | answer from the docs and past owner answers. A product choice: decisions page, nudge, the worker goes on with the rest |
| a plan | real-time core: the planner. Others: one Opus explain-back |
| a third finding of one kind | mail the planner the three. No round 3 |
| a hand-over | check every section is there, start a fresh worker on it |
| `main` red | tell every worker: no landing |
| a silent pane | `tuios capture-pane -s bossy-crew -w <pane> --trim` |
| a road step done | mail the planner for the step gate |

Before you end a turn, run one background watch (never poll, never sleep):

```sh
tuios wait-for agent-state --select 'session:bossy-crew' --until needs_input,errored,limit_reached --timeout 3000000 --json
```

## Cockpit

[Cockpit](https://claude.ai/artifact/RFGnHgq9gcwYVJdaRWJcBt): a renderer. Write rows with `ArtifactData` (`get` with `out_dir`, edit with `jq`, `set` with `file_path` and `if_version`), never republish the page. Plain words, "you" for the owner.

| When | Collection |
|---|---|
| a worker starts, stops, is stuck | `content/work`: `{id, title, state, who, since, issue, note}`, state building, checking, waiting-you, stuck, parked or idle |
| a ticket lands | `content/road`: part `status` (done, partial, missing, parked), step `pct` (done 1, partial 0.4). `content/meta`: `updated`, `by`, `headline`, `numbers`. "ready to try" when the owner can try it |
| an agent chose without asking | append to `content/decisions`. Not owner answers |

## Decisions page

[Decisions page](https://claude.ai/artifact/KBkqWhcVWnyKaDYtejFBoC): `ArtifactData` `set` on `questions`: `order, title, question, context, source, sourceUrl, why, options[{id,label,detail,recommended}]`, at most 4 options, one recommended. Batch once a day unless a worker is blocked. Read `answers` only when the owner says so. After acting: `done: true`, `resolution`.

Nudge once per event (new question, a pane waits on approval, a step ready to try), in the background. `answered` means: read `answers` now.

```sh
tuios ask-human 'Bossylights: 2 questions wait for you on the decisions page' -o 'answered' -o 'later' --timeout 3000000
```

## Your own hand-over

At 30% context: hand-over comment on #147, `tuios set-window -w "$TUIOS_PANE_ID" --name lead-old`, start the next lead (`--name lead --cwd <main checkout>`, prompt: "You are the lead. Your pane is already named lead: never rename it. Read docs/agents/lead.md and do it. You take over from a lead that handed over on issue 147."), mail the planner its pane id, `tuios set-agent-state done -m 'handed over'`, stop.
