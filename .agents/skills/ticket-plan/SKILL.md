---
name: ticket-plan
description: Use when you write the plan of a Bossylights ticket, before code - "write the plan", a change of behaviour or of a module edge, a state machine, or a new crate or ui file. Also use when you check someone's plan. Holds the parts of a plan, the slices, dark work, who owns which file, and where the plan goes for review.
---

# A plan that passes in one round

The plan is `plans/<N>.md` in your worktree, committed. Tables, in this order. Prose only where a table cannot say it. Check it against `docs/design/theory.md`.

| # | Part | Must hold |
|---|---|---|
| 1 | **Slices** | the first table. One row per pull request: dark or on, what it proves |
| 2 | **State rows** | state machines are written before code. Every state against every event, one cell each. A cell written "as X" is its own row. No "and so on" |
| 3 | **Expected answers** | each names its source outside the code: a hand table, fixture file, manual with a page, standard, catalog row, or the owner's words. Never "what the code returns today" |
| 4 | **Files** | every file the slice changes, and the hot files from `research/planning/lanes.md` it touches |
| 5 | **Edges** | a new crate, ui file or dependency: the line for `scripts/layers.mjs`, written before the code |
| 6 | **Bytes** | the end-to-end test and the DMX bytes it expects |
| 7 | **Row list** | at the end: every row and cell of part 2 beside its test case |

Use [Repowise](../use-repowise/SKILL.md) to find callers and prior decisions. Check module edges against the source at your ticket commit and `scripts/layers.mjs`.

## Slices

| Rule | How |
|---|---|
| Slices | one pull request each, merged within hours. A branch is never older than a day: merge what is done, dark |
| Dark | nothing a person can reach calls it, and no byte that the tick sends changes. The slice that switches it on says so in its title |
| Modules | the brief names what a worker owns; two workers never own one file. Hot files, one owner at a time: `engine-core` `Command` and `api`, `scripts/layers.mjs`, `engine-server/src/lib.rs`. New code goes in a new file, wired by one line |

## Checks before you send it

- A cell lets an invalid state in and flags it: it must refuse. Both orders of two commands.
- Something outside the Mixer decides between two values for one channel.
- No backward compatibility: no old shows, file versions or migration (`docs/agents/owner-rules.md`, Product).
- A rule for one fixture model: fix the file instead.
- It touches the real-time core (`engine-core`, `engine`, `rt-thread`, `rig`): say so in the first line. State what runs on the tick, and that it does not allocate, lock or wait.
- Work that is not trivial: name the tool that does it or proves it in Files (`principle-build-the-lever`; our rules: `docs/agents/owner-rules.md`, Skills from pstack).
- A new module or a moved seam: run `ousterhout-review`. New shared state, or an effect in a calculation: run `simplicity-review`.

## Send

One route: commit, push, and mail the sha to the planner: `tuios send-agent-message -s bossy-crew -w planner --from "$TUIOS_PANE_ID" '<you> plan #<N> at <sha>: plans/<N>.md'`. Your brief names a verifier: the same line to it. Real-time core: wait for the planner. Else one Opus explain-back of the plan.

## When you check a plan

Answer "plan ok", or a numbered list. Each gap names the part (1 to 7), the row, and a real case that breaks it: a fixture file, a byte, an order of commands.
