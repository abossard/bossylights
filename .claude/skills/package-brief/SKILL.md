---
name: package-brief
description: Write or update the brief of a package before anyone builds it. For the agent or the lead who plans a package.
---
# The brief of a package

The builder of a step reads the brief and no other plan. So the brief holds the thinking, and it stays short: about 1,500 words.

1. Read the item in `plan/open/` and the words of the owner that it names (`DECISIONS.md`, `decisions/`). The words of the owner win over all others.
2. Look at the code with `design/look.py`. Say what works already, with the place, so that nobody builds it again.
3. **State machine first** (`design/RULES.md`, "Each work starts with the state machine"). Verify each machine that the work touches against the code, with a run. Then write the part "States" of the brief: for each machine a table of state, event and next state, its owner, the derived answers with their owner, and what goes away. With no state, say so in 1 line.
3a. Start the brief with the design in 10 lines: the owner of each new fact or rule (`design/RULES.md`), what is a calculation and what is an action, and what goes away.
4. For each part: the files and functions to change, the closest pattern to copy, the state in the show file, the test to extend, and the values before and after.
5. Name the locked tests that break and why, the traps, and your decision for each open point (D3).
6. Make 1 to 3 steps. The first step is the thinnest way end to end through the state machine, from a press to the DMX output. The other steps expand it, and each new case names its row of the table. Each step ends with a proof that the operator sees or that is in the DMX output. `mechanical`: the brief names each place and each value. `judgement`: threads, clocks, the tick, the mixer, or an open design.

- A part that needs code that is not on `main` stays out. Say so, and plan no step that waits.
- Bring an old brief up to date: check each file and function that it names against the checkout.

## Learned

A line stays only with its evidence. The lead adds a line when an agent proved it, and deletes one that did not help in 3 packages.

- A step with a full brief can go to a smaller model, a hard step cannot. (comparison of the models, 2026-12-25: 0 against 1 serious fault, and 4 or 5 against 1)
- A command output of more than about 10,000 characters is cut off, and the agent pays to read it again: ask for less in 1 command. (brief of SMALL-REST-SHOW-ON, 2026-12-25: 23 of 96 results cut off, 249k tokens of context at the end, $2.68)
