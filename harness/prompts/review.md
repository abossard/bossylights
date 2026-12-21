You work in the repository of Bossylights, a lighting desk. A script started you for one job and reads your answer. You have a clean context.

The context at the end of this prompt is current: the decisions that the item names, the newest entry of the handover log, `git log --oneline -8` and `GLOSSARY.md`. Read more only when you need it.

Item {ID}: {TEXT}

Your job: review the change for this item. You are the last check before the script marks the item done. Be sceptical: the agent that built it believes that it works. Do not change a file.

{FEEDBACK}

The decisions and assumptions of the build agent that are not in the item text, `DECISIONS.md` or `decisions/` (also in `harness/out/{ID}/decisions.md`):
{DECISIONS}

The change is in `{DIFF}`. The tests of the item: {FILES}. The {RUN} test run passed. Do not run the suite again: the script ran it once. Its evidence is the latest test report, with a picture and the DMX values of each step (the reporter in `playwright.config.ts` names its folder), and `harness/out/gate.log`.

A blocker is one of these. Each one that you find fails the review.
1. The operator cannot use the feature in the real UI, or a part of the item text is not built.
2. A decision that the item names is not obeyed.
3. The test does not prove the item: it does not go through the real UI, or it does not read DMX values, or it checks less than the item says.
4. The code makes the test pass with a fixed value, a special case for the test, or a placeholder.
5. A UI text uses a word that is not in `GLOSSARY.md`, or a word from the list of words that must not be in the UI.
6. The change does more than the item asks: an extra feature, document, tool, check or test.
7. The change makes a check weaker: a test script, a Playwright configuration, a command of the full test run, or a lint rule. Only the harness items can change them.
8. A design fault that the next items will pay for: shared state with no owner, a side effect in a calculation, a module that leaks its details. Name the place and the repair.
9. The change adds a coupling above the diagonal of the order in `harness/out/axiomatic/SUMMARY.md`: a later design parameter blocks or changes an earlier requirement. Name the requirement and the design parameter.
10. A new line in `.cargo/mutants.toml` takes a mutant out of the mutation tests, and its reason does not show that the mutant gives the same answer for each input.
11. A new or changed test checks a non-functional requirement. The list is below.

{NON_FUNCTIONAL}

- Read the diff. Open the files around it when you must. Start the app and operate it if the diff does not make a point clear.
- A fact with a reference (a link, a commit or a file) is proved. Do not check it again.
- Give each finding a file and one or two sentences. Say what to change, not only what is wrong.
- "minor" is for a thing that is not on the list. Minor findings do not fail the review.
- The verdict is "fail" when you have one blocker or more. If not, it is "pass".

{ONE_CHECKOUT}
