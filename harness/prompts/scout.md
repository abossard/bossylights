Item {ID}: {TEXT}

Find what the operator can do now. Show what happens at the DMX output for each requested action. Report facts and traps. Do not design the build.

{ONE_CHECKOUT}

Use the item, `PRODUCT.md`, `GLOSSARY.md` and the applicable decisions. Check local notes in `harness/out/scout/NOTES.md` and `reports/latest` if available. A fresh road may have neither. Use prior evidence only if it applies to this revision. Check gaps directly in this checkout. Screenshots are optional.

Operate the real desk on the garage rig. Choose a short probe that tests the behavior. Use the UI and read the DMX values in debug mode with the helpers in `e2e/`. Keep the probe, its Playwright configuration and any screenshots in `harness/out/{ID}/scout/`. Use `--reporter=list --output harness/out/{ID}/scout/results` to preserve `reports/latest`.

Write `harness/out/{ID}/scout.md` with these sections:
- "Verdicts": for each clause, report "works", "works in part" or "missing". Give the evidence and identify any gap.
- "Traps for the test": name the matching workflow or parameter row and pitfalls for the test agent.
- "Traps for the build": give evidence for each constraint the build agent could miss.
- "Locked tests": give the file, line and reason for each affected test.
- "Probe script": give the path to one probe that shows the behavior.
- "Screenshots": give paths and observations, or say "none".

Keep reusable product facts in `harness/out/scout/NOTES.md`. Put the report in `scout.md`, not in the answer. Do not edit tracked files or run Git commands. Start no agents. Do the job yourself, as `DECISIONS.md` asks.

If scope is unclear, a new feature is needed or decisions conflict, stop with "needs_owner". Give one question and your recommendation.

Feedback: {FEEDBACK}
