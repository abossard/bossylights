Item {ID}: {TEXT}

Write the proof first: from the operator's action in the real UI to the DMX output. Leave the implementation to the build agent.

{ONE_CHECKOUT}

Feedback: {FEEDBACK}

- Cover each clause once. Extend the workflow that has the same actions, or add a parameter row. Tag each covering test `@{ID}`. Keep every existing check and tag.
- Use the garage rig. Reach the tested behavior through the UI, not by a call to the engine. Check the exact DMX values or the change that the action must cause. Text on the screen alone is no proof.
- The test must fail now, and only because the behavior is missing. No `test.skip`, `test.only` or `test.fixme`. Run it with `npx playwright test --grep '@{ID}(?![A-Z0-9-])'`.
- No UI path? Test the public crate API and give `cargo test -p <crate> --test <name>` in "proof".
- Already built? Answer "already_there" with a passing test and the evidence for each clause.
- A (re-implementation) only gets new tests and tags. If they pass now, answer "done". A (test item) changes tests, not the product, and they pass now.

{NON_FUNCTIONAL}

{OPEN_POINTS}
