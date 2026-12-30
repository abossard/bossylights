# Bossylights

A live lighting desk for clubs, mobile rigs and DJ sets: one Rust engine in `crates/`, one UI in `ui/`. The engine owns the lighting rules and keeps sending DMX when the UI fails. The goal is to build every item in `plan/`. Judge each change by what the operator can do with it.

Read only what the task needs:

- `PRODUCT.md`: the scope.
- `GLOSSARY.md`: the words of the UI, and the words that must not be in it. Read it before you change UI text. Add a new term there first.
- `DECISIONS.md` and `decisions/`: the reason for each rule. Look up the marks that your task names, such as (Q 50).
- `design/RULES.md`: the design rules, and who decides what. Read it before you write a brief, code or a review.
- `design/look.py`: small answers about Rust and TypeScript code. Ask `outline FILE`, `show NAME` or `uses NAME` before you read a file, and `log FILE` for the faults of a log. When 2 things have one name, `uses --exact` tells them apart.
- `design/round4/GOAL.md`: the goal that the owner locked in, and what wins when 2 texts disagree. Read it before you build a part of the desk.
- `plan/`: one folder for each item. `node harness/run.mjs plan-index` prints the index.
- `harness/prompts/orchestrator.md`: only for the lead of a harness run.

## Work

- Work on `main` in this checkout. Commit and push often. Make no worktree and no branch, also not for the harness or a batch (the owner, 29 December 2026: "Can we stop with the stupid road to X stuff? And generally work in the main checkout?").
- Put scratch files in `harness/out/` and build output in the shared `target/`. Make no copies of the repository.
- While a harness step is active, the harness owns `plan/`, commits and pushes. A hook refuses these to a worker.
- Do what the task asks and nothing beside it: no extra features, documents, tools or checks.

## Proof

- A feature is done when its end-to-end test passes: from a press in the real UI to the DMX values at the output, on the garage rig. THEATRE-RIG adds a second rig. Write that test first. Extend an existing workflow in `e2e/workflows/` before you add one.
- One agent writes the test and another writes the code. The build agent changes no test.
- When no UI path reaches the behavior, test the public API of the crate. No unit tests.
- Compare values before and after the action. A test never sleeps, and never asserts a time, a speed or a memory size.
- There is no CI. The local suite is the gate.

## Speed

Keep work off the output path, make few copies, and let each running part report its own load. Measure before you optimize. Set no fixed limits for time or memory, because they depend on the hardware.

## The owner

- Let the owner try behavior in the real desk, or in a simulation that says it is one. Ask for no review of prose or code. Silence is not approval.
- Text that an operator or the owner reads follows ASD-STE100. Everything else is plain English.
