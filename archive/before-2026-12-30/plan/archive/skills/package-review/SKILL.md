---
name: package-review
description: Review a finished package for faults of behavior, or refute the findings of another reviewer. For the review agents.
---
# The review of a package

Change nothing and build nothing. Trust no report: read `git diff BASE..HEAD` in parts, the item and the brief.

Look in this order:
1. A clause of the item or a decision of the owner that is missing or built in another way.
1a. A difference between the code and the part "States" of the brief: a state or a transition that the table does not have, a stored value that repeats a state, a derived answer with a second owner.
2. A decision in a second place that no tool sees (the last list in `design/RULES.md`).
3. A test that would pass with the part broken, or that depends on the order of 2 threads.
4. What the operator meets in a real night: a wrong DMX value, a press that does the wrong thing, a control that moves under the finger, state that is lost after Save and Open.
5. Work, a wait or a lock on the tick, audio and device threads. A wait with no end. A list with no bound.
6. More code or tests than the need.

- Try to refute each finding with the code before you report it. At most 10.
- A finding has the place, what the operator does, what is wrong then, and the lines that show it. Taste is no finding.
- For a review of the design, use the skills `ousterhout-review` and `simplicity-review` (`~/.claude/skills/`). A pattern of the project is no fault.

## Learned

A line stays only with its evidence. The lead adds a line when an agent proved it, and deletes one that did not help in 3 packages.

- 2 reviewers that worked apart found the same serious faults in a small step. (comparison of the models, 2026-12-25)
