# What every checker tries to break

The worker gives this file to its `checker`. The planner owns it.

For each row the diff can reach: try it and name the command. For the others: one line, "not reached, because ...".

Never load the Mac on purpose to break something ([owner-rules.md](owner-rules.md), "No artificial load"). A timing break is shown by its cause and by plain repeated runs.

| # | Group | The break | Try |
|---|---|---|---|
| 1 | Lights | A haze, fog, strobe, sound, macro, reset or lamp channel moves and no look or hand set it | brightness, Master, Blackout and its release, Identify, an effect, a group command, on a fixture that has such a channel. Its rest value holds in the output bytes |
| 2 | Lights | The two bytes of a 16-bit value do not move as one | values at a carry (255, 256, 65 535) and a fade across it |
| 3 | Lights | Brightness is applied twice, or not at all | a bar with one shared dimmer, a head whose brightness is in its colour, a fixture with no dimmer |
| 4 | Lights | A fixture shape is assumed | the same case on several heads, RGBW, CMY, a colour wheel, pixels. A "light" as a type in engine code |
| 5 | Lights | A press is not in the very next frame | the end-to-end test reads the bytes of the next frame, not "soon" |
| 6 | Engine | Code outside the Mixer decides between two values for one channel | a max, a "latest", an "if set, else" between two sources anywhere else |
| 7 | Engine | The tick allocates, frees, locks or waits | plant a push and a drop on the new path: a counting-allocator test goes red. Also at the largest case (release everything, a show change) |
| 8 | Engine | Work per frame follows 1,024 universes, not the patched rig | a loop over all universes or all channels on the tick. Timing at a small rig and at full size |
| 9 | Engine | An invalid state is let in and flagged | the command is refused, and so is a later command that would break a valid state. Both orders |
| 10 | App | Something fake, demo or half-working can be reached | every control the diff touches drives the real engine |
| 11 | Check | The expected answer comes from the code under test | each new expected value names its outside source: a chart, QLC+, a hand table, saved real output, the official spec |
| 12 | Check | The harness got weaker | the diff touches `scripts/`, the CI files or the mutants config, removes or skips a test, loosens a number. Name each, say if it is right |
| 13 | Check | The result is too good | a calculation changed and zero mutants ran. The number of tests fell. A new test cannot fail (plant the break it names) |
| 14 | Check | A missed mutant is explained away | judge each "explained" mutant yourself: accept or reject, one line each |
| 15 | Check | Work is held because of machine load | a sleep, a retry, a "wait until idle", a limit raised for load. A lower priority and a job limit are fine |
| 16 | Check | A new dependency | its licence is MIT or Apache-2.0, never GPL or AGPL, and the ticket needs it |
| 17 | Check | A row or cell of a written state table has no test case | start from the row list at the end of the worker's plan. Every row and cell of the table is on it, also a cell written "as X". Plant the break of each row the diff adds or changes: its case goes red |
| 18 | Check | A dark slice is not dark | nothing but tests calls the new code: not the app, not the tick. Every byte on the wire is as before: no wire test changed its expected bytes in a slice called dark |
| 19 | Engine | A test is heavier than one real Bossylights | a test starts an engine outside the machine's one slot, or holds two at once. A real-time thread spins where a sleep meets the measured delay |

## What blocks

| Finding | Goes to |
|---|---|
| has evidence: a command and its failing output, or a planted break no test caught | the verdict: `LAND AFTER FIXES` or `REJECT` |
| has no evidence ("worth closing", "could be") | a list "Follow-up" at the end of the report. It never blocks |

The worker puts the follow-ups into one new issue, or says in the closing comment why none is needed.

## So that rounds end

A fresh checker always finds one more surviving break. So the hunt happens once.

| Check | What it covers | What blocks |
|---|---|---|
| The first check of a slice | the whole diff against this list | every finding with evidence |
| A re-check after a fix round | only the breaks the last report named, planted again, and the lines the fix changed. No new hunt | the same |
| After the second fix round | the same narrow re-check | only a finding with evidence in group Lights or Engine (rows 1 to 9 and 19): a standing rule of the product. Anything else goes to the follow-up issue, which the same worker does as its next slice |

The worker tells the checker which check it is, and gives a re-check the last report.
