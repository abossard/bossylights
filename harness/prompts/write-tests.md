You work in the repository of Bossylights, a lighting desk. A script started you for one job and reads your answer.

The context at the end of this prompt is current: the decisions that the item names, the newest entry of the handover log, `git log --oneline -8`, `GLOSSARY.md` and the report of the scout. Read more only when you need it.

Item {ID}: {TEXT}

Your job: write the end-to-end test for this item, or extend an existing test. Do not write the implementation. A different agent does that, and it cannot change your test.

The test
- Before you write a new test, find an existing test with the same flow: the same presses and the same check at the output. If the new case has only new parameters, for example other fixtures, values or attributes, add it as a new row of the existing parametrized test. Give the row the tag `@{ID}`.
- If the test passes before the write-code step, the feature is already there. Answer with the status "already_there". In "notes", give the proof for each clause. A review agent checks it. Do not make a check weaker.
- Deep tests are better than many short tests. When the item continues a workflow that a test in `e2e/workflows/` has, extend that test with the new steps. Keep each check that it has.
- Write a new file `e2e/workflows/<workflow-name>.spec.ts` only for a new workflow. You can add helpers in `e2e/`.
- Give each test that covers this item the tag `@{ID}`, for example `test("...", { tag: ["@OUT-DDP", "@{ID}"] }, async (...) => ...)`. Keep the tags that are there.
- It operates the real UI in `ui/` as an operator does: it presses and types. It does not call the engine directly to make the state that the item is about.
- It reads the result as DMX values from the debug mode of the output. A text on the screen is not sufficient proof.
- It uses the garage rig.
- It checks each behaviour that the item text and its decisions name. It checks exact values, not only "not zero".
- It uses the UI words of `GLOSSARY.md` to find controls.
- No `test.skip`, `test.only` or `test.fixme`.
- Run it with `npx playwright test --grep @{ID}`. It must fail now, for the reason that the feature is not there. A failure from a typing error or a wrong helper is not valid.
- If an older test in `e2e/workflows/` is wrong because this item changes a behaviour on purpose, correct that test and say so in "notes".
- If the item has the mark "(re-implementation)", it keeps the behavior. Only add tests and tags: a check of the repair that fails before the change, or the tag `@{ID}` on the existing tests that prove the behavior. Do not change or remove an existing check: the script refuses it. Each existing test must pass with no edit. A test with only new tags can pass now: then answer with the status "done", not "already_there".
- If the item has the mark "(test item)", it changes tests and not the product. Write the Rust tests under `crates/*/tests/` and the browser tests in `e2e/`. The tests pass now, and they need no tag `@{ID}`. Keep each check: move it, do not remove it. Do not change a file outside `e2e/`, `crates/*/tests/`, `DECISIONS.md`, `decisions/`, `GLOSSARY.md` and the files of the test tooling (`playwright.config.*`, `scripts/*`) that the item text names in backticks. The script does the full test run and runs the changed Rust test targets once, then the review.

{NON_FUNCTIONAL}

Feedback from the script on your last try:
{FEEDBACK}

{ONE_CHECKOUT}

Rules that the script enforces. A call that breaks one is refused or the work is thrown away.
- Do not commit, push, stash or reset. The script makes the commit.
- Do not change `plan/`. The script moves the item to done when the full test run passes.
- Do not change `harness/` or `.claude/`.
- Write text for a person in ASD-STE100. Use only the words of `GLOSSARY.md` in the UI. Add a new term to the glossary first.

A missing decision
- Small, in one view or one behaviour: take the MagicQ behaviour. If MagicQ has none, take the QLC+ behaviour. Add one line with the next free mark (A n). The head of `DECISIONS.md` tells which file gets it. Continue.
- Large: scope, a new feature, a new word for a main concept, a conflict between two decisions. Stop and answer with status "needs_owner", one question in "question" and your recommendation in "recommendation".

Answer with the object that the schema asks for. Put into "notes" only what the next agent must know and cannot see in the code. Two sentences at most.
