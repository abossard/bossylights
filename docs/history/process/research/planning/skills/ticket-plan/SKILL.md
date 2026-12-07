---
name: ticket-plan
description: Write or check the plan of a Bossylights ticket (`plans/<N>.md`) so it passes its review in one round. Use before building any ticket that changes behaviour or a module edge, and when asked to check such a plan.
---

# A plan that passes in one round

A plan is tables, in this order. Prose only where a table cannot say it.

| # | Part | Must hold |
|---|---|---|
| 1 | **Slices** | the first table. One row per pull request: dark or on, what it proves. Each lands within hours |
| 2 | **State rows** | every state against every event, one cell each. A cell written "as X" is its own row. No "and so on" |
| 3 | **Expected answers** | each names its source outside the code: a hand table, fixture file, manual with a page, standard, catalog row, or the owner's words. Never "what the code returns today" |
| 4 | **Files** | every file the slice changes, and the hot files from `research/planning/lanes.md` it touches |
| 5 | **Edges** | a new crate, ui file or dependency: the line for `scripts/layers.mjs`, written before the code |
| 6 | **Bytes** | the end-to-end test and the DMX bytes it expects |
| 7 | **Row list** | at the end: every row and cell of part 2 beside its test case |

## Checks before you send it

- Does a cell allow an invalid state and flag it? It must refuse. Both orders of two commands.
- Does anything decide between two values for one channel outside the Mixer?
- Does it touch `crates/engine-core`, `crates/engine/src/tick.rs`, `crates/rt-thread` or `crates/outputs`? Say so in the first line. The lead forwards it to the planner. State what runs on the tick and that it does not allocate, lock or wait.
- Does it add a rule for one fixture model? Fix the file instead.
- New module or a moved seam: run `ousterhout-review` on the module table. New shared state or an effect in a calculation: run `simplicity-review`.

## Send

`tuios ask-agent -s bossy-crew -w <your verifier> "<you> plan #<N>: <path>"`. No answer in 10 minutes on a question to the lead: take your recommendation, write it in the plan, go on.

## When you check a plan

Answer "plan ok", or a numbered list. Each gap names the part (1 to 7), the row, and a real case that breaks it: a fixture file, a byte, an order of commands.
