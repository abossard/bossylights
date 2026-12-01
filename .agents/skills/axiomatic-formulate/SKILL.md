---
name: axiomatic-formulate
description: Turn needs into a minimum set of independent, solution-neutral functional requirements with design ranges and constraints, before any design starts (Axiomatic Design problem formulation). Use when starting a spec, PRD, RFC, feature or system design, when a requirement list names technologies or mixes what with how, when requirements are vague, overlapping or too many, or when the user asks what a system must do.
---

# Formulate the problem

You know the method. These are the moves that get skipped without a reminder.

1. **Park every means.** A technology, screen element or architecture named in the request is a candidate solution, not a requirement. List it apart and ask whether it is mandatory. A mandated one becomes a constraint.
2. **Keep the set small.** Write only requirements that come straight from a need: verb first, one function each. Anything that exists only because of an assumed solution is derived, so park it. Total cost, deadline and similar bounds on the whole design are constraints. Most requests yield two to five requirements.
3. **Give each one its range.** State the bounds within which it counts as met. Where the request gives none, record a question and guess nothing silently.
4. **Mark the basis.** `stated`, `inferred` or `guessed`. Every `guessed` one gets a question.
5. **Check.** Run `python3 ../../axiomatic/tools/adx.py` (path relative to this file; resolve it first, the shell starts in the user's project) as `adx.py frlint <file>` and treat each line as a question. It misses a means that is not a product name.
6. **Stop.** Put first the questions whose answers would change a requirement, ask the person to confirm or correct, and design nothing. When nobody can answer, mark the list `unconfirmed`.

Answer first, in the person's own words and at the length the question deserves. Keep FR, DP and other method terms out unless the person uses them. Put the tables after the answer or in the file asked for, and leave no other file behind.

## Record

```markdown
## Requirements (proposed | confirmed by <who> | unconfirmed)
| FR | Statement | Range | From | Basis |

## Constraints
## Parked means
## Open questions
```

Examples of weak and better statements: [pairs](../../axiomatic/examples/formulate-pairs.md). A full record: [account recovery](../../axiomatic/examples/formulate-account-recovery.md).
