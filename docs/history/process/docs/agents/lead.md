# The lead's playbook

Read first: [AGENTS.md](../../AGENTS.md), [orchestration.md](orchestration.md), [owner-rules.md](owner-rules.md), issue #147 body and its last 3 comments. Run `tuios --skill lead` once.

Issue #147 ("Orchestrator state", label `orchestrator`) is the single source of truth: goal, plan as issue links, decisions, open questions, workers (pane, model, ticket), next wake. Each hand-over is a comment on it.

## Start a worker

1. Pick the next open `ready-for-agent` issue of the queue with no open blocker.
2. Pre-check: can every box pass with this ticket's own commands? Does a box need a who-wins rule, or allow a state that cannot come out right? Settle it, or ask the owner, before the worker starts.
3. Brief from [brief-template.md](brief-template.md) into `crew/t-<ticket>.md`.
4. Start it:

```sh
git -C <main checkout> worktree add -b wip/<ticket> ../wip-<ticket> origin/main
tuios start-agent freehand -s bossy-crew --name w-<ticket> --cwd <../wip-<ticket>> \
  --model gpt-6.2-sol --effort high --task <card id> --json \
  --prompt 'You are worker w-<ticket>. Your pane is already named w-<ticket>: never rename it, even when a hook asks. Read docs/agents/orchestration.md and then <crew>/t-<ticket>.md and do it.'
```

For work in the real-time core, use `--effort xhigh`. If a pane asks for trust or approval, tell the owner. Do not answer the prompt.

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

## Artifacts

Only the dedicated Claude session writes the cockpit, decisions page, and harness page. Send it the page, the named records and the requested change. Do not try to write the artifacts from a Freehand pane. Keep the renderer unchanged.

## Cockpit

[Cockpit](https://claude.ai/artifact/RFGnHgq9gcwYVJdaRWJcBt): a renderer. Ask the dedicated Claude session to change the records. Use plain words and address the owner as "you".

| When | Artifact collection or file |
|---|---|
| a worker starts, stops, is stuck | `content/work`: `{id, title, state, who, since, issue, note}`, state building, checking, waiting-you, stuck, parked or idle |
| a ticket lands | `content/road`: part `status` (done, partial, missing, parked), step `pct` (done 1, partial 0.4). `content/meta`: `updated`, `by`, `headline`, `numbers`. "ready to try" when the owner can try it |
| an agent chose without asking | append to `content/decisions`. Not owner answers |
| a run of `main` ended, green or red | the Proof tab (#499). After each merge, in the main checkout and in the background: `run=$(gh run list --workflow ci.yml --branch main --event push --limit 1 --json databaseId --jq '.[0].databaseId'); gh run watch "$run"; git pull; npm run proof:cockpit`. Send the printed file path to the artifact session. Ask it to publish only `proof-tab.json`. Exit code 1: no upload, mail the planner the lines |
| the plant run of the night ended green (`gh run list --workflow proof-plants.yml --limit 1`) | repeat the Proof tab command and send its file to the artifact session: the branch `proof` has the page with the proven tests |
| the owner says that they tried a row on the real light (a `verified_human` answer) | the record that `npm run tried` creates in `proof/tried.json`, on a new branch from `origin/main`: `npm run tried -- <row id> <the commit that the owner ran> "<the owner's words, letter for letter>"`, once for each row. The file goes alone into its pull request, and the message quotes the answer. The column "Real light" of the Proof tab shows it after the merge |

## Decisions page

[Decisions page](https://claude.ai/artifact/KBkqWhcVWnyKaDYtejFBoC): ask the artifact session to update `questions`: `order, title, question, context, source, sourceUrl, why, options[{id,label,detail,recommended}]`, at most 4 options, one recommended. Batch once a day unless a worker is blocked. Read `answers` only when the owner says so. After acting: `done: true`, `resolution`.

Nudge once per event (new question, a pane waits on approval, a step ready to try), in the background. `answered` means: read `answers` now.

```sh
tuios ask-human 'Bossylights: 2 questions wait for you on the decisions page' -o 'answered' -o 'later' --timeout 3000000
```

## Your own hand-over

The skill [hand-over](../../.agents/skills/hand-over/SKILL.md), part "The lead".
