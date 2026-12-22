Item {ID}: {TEXT}

Prove the requested behavior from an operator action to the expected DMX output. Write or extend the test first. Do not write the implementation.

{ONE_CHECKOUT}

Choose the clearest proof for each clause and its decisions. Keep test changes in `e2e/` and `crates/*/tests/`. Use `crates/*/oracle/` only for required test data.
- Extend an existing workflow when the actions match. Add a parameter row if only the inputs change. Create `e2e/workflows/<workflow-name>.spec.ts` only for a new workflow. Keep existing tags and checks. Tag each covering test `@{ID}`.
- Use the garage rig. Press and type in the real UI using `GLOSSARY.md` terms. Do not set up the behavior under test by calling the engine directly. Check exact DMX values or required changes in debug mode. Screen text alone is not proof.
- Run only the item test with `npx playwright test --grep '@{ID}(?![A-Z0-9-])'`. Missing behavior must cause the failure. Fix a broken test or helper before you report the result. No `test.skip`, `test.only` or `test.fixme`.
- If no UI path reaches the item, test the public crate API, not private functions. Use the item's proof or supply `cargo test -p <crate> --test <name>` in "proof". Do not substitute this for a workflow test.
- For a feature that already works, return "already_there" only with a passing test and proof of every clause in "notes". If the owner changed a requirement, identify any authorized change to an older check. Never weaken a test to get a pass.

Special items
- (re-implementation): preserve behavior. Only add tests and tags. Keep every existing check unchanged. For a passing test with only a new tag, return "done", not "already_there".
- (test item): change tests, not the product. They must pass now and need no item tag. Preserve all checks. Change test tooling only when the item names the file in backticks. The harness checks affected work, including changed Rust targets, before review.

{NON_FUNCTIONAL}

Keep "notes" to two sentences. For a small gap in one view, follow MagicQ, then QLC+. Record the decision with the next free A number per `DECISIONS.md`. For a change of scope, new feature, key term or conflict, stop with "needs_owner". Give one question and your recommendation.

Use ASD-STE100 only for UI text and for a question to the owner. Use only `GLOSSARY.md` terms in the UI. Add new terms there first.

Feedback: {FEEDBACK}
