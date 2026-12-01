---
name: axiomatic-decompose
description: Design from agreed requirements with Axiomatic Design. Choose one design parameter per functional requirement, write the design matrix at every level, keep it uncoupled or decoupled, and decompose by zigzagging. Use when turning requirements into an architecture, module boundaries, interfaces, a data model or a work breakdown, when deciding the order in which to build, tune or migrate parts, or when a planned design should be checked for coupling before it is built.
---

# Decompose by zigzagging

You know the method. These are the moves that get skipped without a reminder.

1. **Start from confirmed requirements.** With none, use `axiomatic-formulate` first. With unconfirmed ones, design one level and call it provisional.
2. **One DP per requirement,** named as a noun. Where several candidates could serve, choose with `axiomatic-select`.
3. **Write the matrix as a Markdown table** of X and 0, requirements as rows. An X means: a change to this DP can push this requirement out of its range. Use `?` for a cell nobody checked, and give the reason for each X off the diagonal.
4. **Let the tool classify it:** `python3 ../../axiomatic/tools/adx.py` (path relative to this file; resolve it first, the shell starts in the user's project), as `adx.py matrix <file>`. Do not reorder by hand.
   - Uncoupled: go on.
   - Decoupled: fine. Write the sequence into the record. It is the order to build, tune and change.
   - Coupled: repair before going deeper. Remove a mark the tool names by redefining a DP, or add or split a DP, or choose another DP. If nothing works, take the requirements back to the person.
5. **Derive the next level only from the chosen DP,** and note the constraints it puts on its children. Repeat steps 2 to 4 there. Stop where a DP can be built without another design decision.
6. **Check upward.** When a child DP affects a requirement in another branch, add that X to the parent matrix and classify the parent again.

Answer first, in the person's own words and at the length the question deserves. Keep FR, DP and other method terms out unless the person uses them. Put the tables after the answer or in the file asked for, and leave no other file behind.

## Record

```markdown
## Level 1
| FR | DP |
<matrix>
Class: decoupled. Sequence: DP1, then DP2.
Why (FR2, DP1): <reason>
Constraints from DP1: <what lower levels must respect>
```

Number children with a dot (FR1.1). A worked design over two levels: [documentation search](../../axiomatic/examples/decompose-doc-search.md). When a repair moves a module boundary, check it with `ousterhout-review`.
