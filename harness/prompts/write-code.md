Item {ID}: {TEXT}

Make this work for the operator in the real desk: in `ui/`, on the Rust engine.

{ONE_CHECKOUT}

Tests of this item: {FILES}
Feedback: {FEEDBACK}

- Choose the simplest complete change that fits the code. {DESIGN_ORDER}
- Tests, their locks and the test tooling belong to the test agent. If a locked test is wrong, answer "test_wrong" with the files and the evidence.
- A (re-implementation) keeps the behavior and every test.
- Run `npx playwright test <files> --grep '@{ID}(?![A-Z0-9-])'` or the proof of the item. The harness runs the rest.
- Before you answer, check the result against the blockers in `harness/prompts/review.md`.
- Put each decision or assumption that the item does not cover into "decisions": what, the options, and why.

{OPEN_POINTS}
