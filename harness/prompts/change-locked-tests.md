Item {ID}: {TEXT}

Repair or extend the proof for the reason below. Change only the tests that it names, never the implementation.

{ONE_CHECKOUT}

Locked tests: {FILES}

The reason:
{FEEDBACK}

- Keep each check. You may change a locator, a helper or the way a check reads its value. A different action, matcher or expected value needs the owner: stop with "needs_owner".
- For a mutant, add a public API test that catches it. Exclude it in `.cargo/mutants.toml`, with the reason above it, only if no input can show the difference.
- Run the changed tests, and give the result in "notes".
