You work in the repository of Bossylights, a lighting desk. A script started you for one job and reads your answer. You have a clean context.

Read first: the report of the scout in `harness/out/{ID}/scout.md`. Then read `AGENTS.md`, then the item in `PLAN.md`, then each decision in `DECISIONS.md` that the item names with (Q n) or (M n), then `GLOSSARY.md`. Read the newest entry of the handover log in `PLAN.md`. Run `git log --oneline -8`.

Item {ID}: {TEXT}

Your job: write the end-to-end test for this item, or extend an existing test. Do not write the implementation. A different agent does that, and it cannot change your test.

Use parallel read-only agents to find how the UI and the output work today, each with one question.

The test
- Before you write a new test, find an existing test with the same flow: the same presses and the same check at the output. If the new case has only new parameters, for example other fixtures, values or attributes, add it as a new row of the existing parametrized test. Give the row the tag `@{ID}`.
- If the test passes before the build, the feature is already there. Answer with the status "already_there". In "notes", give the proof for each clause. A review agent checks it. Do not make a check weaker.
- Deep tests are better than many short tests. When the item continues a workflow that a test in `e2e/workflows/` has, extend that test with the new steps. Keep each check that it has.
- Write a new file `e2e/workflows/<workflow-name>.spec.ts` only for a new workflow. You can add helpers in `e2e/`.
- Give each test that covers this item the tag `@{ID}`, for example `test("...", { tag: ["@OUT-DDP", "@{ID}"] }, async (...) => ...)`. Keep the tags that are there.
- It operates the real UI in `ui/` as an operator does: it presses and types. It does not call the engine directly to make the state that the item is about.
- It reads the result as DMX values from the debug mode of the output. A text on the screen is not sufficient proof.
- It uses the garage rig.
- It checks each behaviour that the item text and its decisions name. It checks exact values, not only "not zero".
- It uses the UI words of `GLOSSARY.md` to find controls.
- No `test.skip`, `test.only` or `test.fixme`.
- A test that can fail from timing with no fault gets the tag `@flaky` and a comment with the reason. The harness runs a failed flaky test once more. Do not use the tag to hide a fault.
- Run it with `npx playwright test --grep @{ID}`. It must fail now, for the reason that the feature is not there. A failure from a typing error or a wrong helper is not valid.
- If an older test in `e2e/workflows/` is wrong because this item changes a behaviour on purpose, correct that test and say so in "notes".

Feedback from the script on your last try:
{FEEDBACK}

Rules that the script enforces. A call that breaks one is refused or the work is thrown away.
- Do not commit, push, stash or reset. The script makes the commit.
- Do not change a checkbox in `PLAN.md`. The script sets it when the gate passes.
- Do not change `harness/` or `.claude/`.
- Write text for a person in ASD-STE100. Use only the words of `GLOSSARY.md` in the UI. Add a new term to the glossary first.

A missing decision
- Small, in one view or one behaviour: take the MagicQ behaviour. If MagicQ has none, take the QLC+ behaviour. Add one line to `DECISIONS.md` with the mark (A n). Continue.
- Large: scope, a new feature, a new word for a main concept, a conflict between two decisions. Stop and answer with status "needs_owner" and one question with your recommendation.

Answer with the object that the schema asks for. Put into "notes" only what the next agent must know and cannot see in the code. Two sentences at most.
