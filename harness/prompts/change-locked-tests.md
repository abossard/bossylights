Item {ID}: {TEXT}

Restore or extend the proof of the requested behavior. Change only the tests identified by the reason below. Do not change the implementation.

{ONE_CHECKOUT}

Locked tests: {FILES}

The reason:
{FEEDBACK}

Inspect the current changes with `git status`. Keep each existing check. If a locator or helper is wrong, fix only that part. A different operator action, expected value or check requires the owner's decision. If it is missing, stop with "needs_owner" and explain the question and your recommendation.

For an assigned mutant, add a public API test that catches it. Exclude it in `.cargo/mutants.toml` only if no input can distinguish it. Put the reason above the entry. Do not run mutation tests yourself.

Stay within the assigned test files in `e2e/` and `crates/*/tests/`, the permitted mutation exclusions and any required decision or glossary entries. Run the changed tests with `npx playwright test <files>` or `cargo test -p <crate> --test <name>`. Give the result and any remaining failure in "notes" in at most two sentences.
