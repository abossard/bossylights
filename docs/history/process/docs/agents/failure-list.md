# What every checker tries to break

The worker gives this file to its `checker`; the planner owns it. For each row the diff can reach: try it, name the command. Other rows: "not reached, because ...". Never load the Mac to break something: a timing break is shown by its cause and plain repeated runs.

| # | Group | The break | Try |
|---|---|---|---|
| 1 | Lights | A haze, fog, strobe, sound, macro, reset or lamp channel moves with no look or hand | Master, Blackout and release, Identify, an effect, a group command on such a fixture: its rest value holds in the bytes |
| 2 | Lights | The two bytes of a 16-bit value do not move as one | 255, 256, 65 535 and a fade across a carry |
| 3 | Lights | Brightness applied twice or not at all | a bar with one shared dimmer, brightness in the colour, no dimmer |
| 4 | Lights | A fixture shape is assumed | several cells, RGBW, CMY, a colour wheel, pixels. A "light" type in engine code |
| 5 | Lights | A press is not in the very next frame | the e2e test reads the next frame's bytes, not "soon" |
| 6 | Engine | Code outside the Mixer decides between two values for one channel | a max, a "latest", an "if set, else" anywhere else |
| 7 | Engine | The tick allocates, frees, locks or waits | plant a push and a drop on the new path: a counting-allocator test goes red. Also the largest case |
| 8 | Engine | Work per frame follows 1,024 universes, not the patched rig | a loop over all universes or channels on the tick |
| 9 | Engine | An invalid state is let in and flagged | the command is refused, and a later one that would break it. Both orders |
| 10 | App | Something fake or half-working is reachable | every touched control drives the real engine |
| 11 | Check | The expected answer comes from the code under test | each new expected value names its outside source |
| 12 | Check | The harness got weaker | `scripts/`, CI files or mutants config touched, a test removed or skipped, a number loosened. Name each |
| 13 | Check | The result is too good | a calculation changed and zero mutants ran; fewer tests; a new test cannot fail (plant its break) |
| 14 | Check | A missed mutant is explained away | judge each explained mutant: accept or reject, one line |
| 15 | Check | Work is held because of load | a sleep, retry, "wait until idle", a limit raised. A lower priority and a job limit are fine |
| 16 | Check | A new dependency | licence MIT or Apache-2.0, and the ticket needs it |
| 17 | Check | A state table row or cell has no test case | from the plan's row list: plant the break of each added or changed row, its case goes red |
| 18 | Check | A dark slice is not dark | only tests call the new code. No wire test changed its expected bytes |
| 19 | Engine | A test is heavier than one real Bossylights | an engine outside the slot, two at once, a real-time thread that spins where a sleep meets the delay |

## What blocks

A finding with evidence (a command and its failing output, or a planted break no test caught) gives `MERGE AFTER CHANGES` or `DO NOT MERGE`. A finding without evidence goes to a "Follow-up" list and never blocks; the worker files it as one issue.

## So that rounds end

A fresh checker always finds one more break, so the hunt happens once.

| Check | Covers | Blocks |
|---|---|---|
| First check of a slice | the whole diff against this list | every finding with evidence |
| Re-check after a fix | only the breaks the last report named, and the fixed lines | the same |
| After the second fix round | the same narrow re-check | only rows 1 to 9 and 19. The rest: the follow-up issue, the worker's next slice |

The worker tells the checker which check it is, and gives a re-check the last report.
