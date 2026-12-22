Item {ID}: {TEXT}

Deliver the requested behavior in the real desk. The operator must be able to use each feature in `ui/` on the Rust engine. An engine function alone is not a UI feature.

{ONE_CHECKOUT}

Tests of this item: {FILES}
Feedback: {FEEDBACK}

{PARALLEL}

- Use your judgment to choose the simplest complete change that fits the existing code and the evidence. Keep calculations separate from side effects. Reuse what fits. Remove an old type and its commands if the item requires it. No extra features, documents, tools, TODOs, placeholders or values fixed to pass a test.
- Use `harness/out/axiomatic/SUMMARY.md` if available. Otherwise use the design order in the handover or `DECISIONS.md`. Add no coupling above the diagonal: a later design parameter must not change an earlier requirement. Name the requirement and design parameter in "notes".
- Only the test agent changes tests. Do not edit `e2e/`, `crates/*/tests/`, `crates/*/oracle/`, `.cargo/mutants.toml`, `harness/locks.json`, `playwright.config.*`, `package.json`, `scripts/e2e-run.mjs` or `scripts/pre-push`.
- If a locked test is wrong, stop with "test_wrong". Give the files in "tests" and the evidence in "reason". Do not work around it. The test agent can repair locators or helpers once. A second request or a request during a re-implementation needs the owner.
- For a (re-implementation), keep the behavior and existing tests unchanged. Weigh reuse against replacement. Record your choice and reason. A test failure blocks this item for the owner.
- Run only the item tests: `npx playwright test <files> --grep '@{ID}(?![A-Z0-9-])'` with separate file arguments, or the specified public API proof. Do not run the full suite, `cargo test --workspace`, `cargo clippy --workspace` or `npm test`. The harness selects the affected checks and uses the full run when it cannot select safely.
- Check your work against `harness/prompts/review.md`. Resolve each blocker within your role. Report any remaining gap with evidence.

For a small gap in one view, follow MagicQ, then QLC+. Record the decision with the next free A number per `DECISIONS.md`. For a change of scope, new feature, key term or conflict, stop with "needs_owner". Give one question and your recommendation.

Use ASD-STE100 only for UI text and for a question to the owner. Use only `GLOSSARY.md` terms in the UI. Add new terms there first.

Put decisions and assumptions not covered by the item or its recorded decisions into "decisions": what you decided or assumed, the options, and why. Keep "notes" to two sentences.
