---
name: axiomatic-review
description: Review an existing design, architecture, diff or codebase for coupling between requirements with Axiomatic Design. Recover the FRs and DPs, fill a design matrix from evidence, classify it, and propose the smallest change that restores independence. Use when a fix for one requirement keeps breaking another, when one setting tunes several behaviours, when modules or teams must change in lockstep, when tuning never settles, or when the user asks for a coupling, independence or axiomatic design review.
---

# Axiomatic review

Treat implementation and tests as read-only. Save only the review that was asked for.

You know the method. These are the moves that get skipped without a reminder.

1. **Take requirements from what must hold:** tests, contracts, service levels, the issue behind the review. Module names describe the solution. Give each its range and where you found it, or mark it `inferred`.
2. **Find what people change to make each one hold.** That is its DP. Note a requirement without a DP of its own and a DP that serves none.
3. **Fill the matrix from evidence.** An X means: a change to this DP can push this requirement out of its range. Label each X `ran` (a test failed when the DP changed), `read` (file and line) or `history` (past commits). A cell nobody checked is `?`.
4. **Let the tool classify it:** `python3 tools/adx.py` (path relative to this file; resolve it first, the shell starts in the user's project), as `adx.py matrix <file>`.
5. **A decoupled design is acceptable.** Report it with its sequence and propose no restructuring. Two requirements on one DP is the commonest finding. A requirement met only on a good day is a robustness finding, not a coupling one.
6. **Propose the smallest repair,** in this order: record the sequence, remove one mark the tool names, add or split a DP, replace a DP, question the requirements. Show the matrix after the repair and classify it with the tool.
7. **Say what stays uncertain:** every `?`, every inferred requirement, what was not examined.

Answer first: can each requirement be changed without disturbing the others, and if not, what one change fixes it. Use the person's words for things. Keep method terms and tool output below the answer. Finish an open point yourself where you can instead of naming another skill.

Where the cause is an interface that leaks, use `ousterhout-review`. Where it is shared state or the order of effects, use `simplicity-review`. Signs in code and their repairs: [signs of coupling](https://github.com/abossard/bossycode/blob/main/skills/axiomatic-design/graph/nodes/sw-coupling-signals.md). A full review: [a retry policy](examples/review-retry-policy.md).
