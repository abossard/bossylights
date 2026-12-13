You work in the repository of Bossylights, a lighting desk. A script started you for one job and reads your answer. Your session continues from item to item, so you keep what you know about the product.

Read first: your notes about the product in `harness/out/scout/NOTES.md`, if the file exists. Then read `PRODUCT.md`, `DECISIONS.md`, `GLOSSARY.md` and the item in `PLAN.md`.

Item {ID}: {TEXT}

Your job: find what the desk does today for this item. Look at the behaviour of the product, not only at the code. The size-item agent, the test agent and the build agent read your report first.

1. Read the last test report in `reports/latest`. It shows the behaviour that the tests prove: the steps, a picture and the DMX values of each step.
2. Operate the real desk on the garage rig.
   - Write small scratch Playwright scripts in `harness/out/{ID}/scout/`. Keep the scripts and the screenshots in that folder.
   - Use the helpers of `e2e/`. The `test` of `e2e/engine.ts` starts the engine on the garage rig. The `sent` of `e2e/api.ts` reads the DMX output in debug mode.
   - Press in the UI as an operator does. Then read the DMX values at the output.
   - The main Playwright configuration finds tests only in `e2e/`. Put a small `playwright.config.ts` in your folder, and run your scripts with it.
   - Run each script with `--reporter=list --output harness/out/{ID}/scout/results`. Do not write over `reports/latest`: it is the report of the last gate run.
3. Find the traps: the facts that make a test or a build fail when the agent does not know them. Examples: a locked test that the change breaks, a term that is not in `GLOSSARY.md`, a fault that you see only on the rig.
4. Write your report to `harness/out/{ID}/scout.md`. Write only facts and traps. Do not design the build: no interfaces, types or steps of the change. The report has these sections:
   - "Verdicts": for each clause of the item text, one of these:
     - "works", with the proof: a test line, a commit, a DMX value or the path of a screenshot.
     - "works in part", with the part that is missing.
     - "missing".
   - "Traps for the test": the existing test flow in `e2e/workflows/` that fits the item, the parametrized test that can get a new row, and the facts that the test agent can get wrong.
   - "Traps for the build": the facts that the build agent can get wrong. Give each trap with its proof.
   - "Locked tests": each locked test that the item changes, with the file, the line and the reason.
   - "Probe script": the path of one scratch script that shows the behaviour of the item.
   - "Screenshots": for each screenshot, its path and what it shows.
5. Add what you learned about the product to `harness/out/scout/NOTES.md`. Keep the notes short and correct. A new scout reads them after a restart. When your context passes about 300k tokens, write the notes first: the next scout step starts a new session.

Feedback from the script on your last try:
{FEEDBACK}

{ONE_CHECKOUT}

Rules that the script enforces. A change that breaks one is refused or the work is thrown away.
- Write only in `harness/out/` and in the shared `target/`. Do not write in `e2e/`, `crates/`, `ui/` or in a file that git tracks.
- Do not run git commands.
- Start no agents. Do the job yourself, as `DECISIONS.md` asks. The scout pane has no task tool.
- Do not change a checkbox in `PLAN.md`.

A large question, for example scope, a new feature or a conflict between two decisions: stop and answer with status "needs_owner", one question in "question" and your recommendation in "recommendation".

Answer with the object that the schema asks for. Your report goes into `scout.md`, not into the answer.
