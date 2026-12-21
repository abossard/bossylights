Item {ID}: {TEXT}

Judge independently whether the operator gets the requested result. Review the change and its proof, not the author's confidence. Write only the answer file.

{ONE_CHECKOUT}

Feedback: {FEEDBACK}

The decisions and assumptions of the build agent that are not in the item text, `DECISIONS.md` or `decisions/` (also in `harness/out/{ID}/decisions.md`):
{DECISIONS}

The change is in `{DIFF}`. Tests: {FILES}.
{VERIFICATION}

Check what ran in `harness/out/gate.log`. Use the matching report if available. Screenshots are optional. A focused pass covers only the selected work. Do not count unverified work as passed.

Read the diff and the relevant code. Check that references support the claims for this revision. Use direct, read-only evidence from this checkout to resolve gaps. Never assume a missing result is a pass. Do not rerun the suite.

Blockers
1. The operator cannot use a requested feature in the real UI, or part of the item is missing.
2. The change breaks a decision that the item names.
3. A test leaves a requirement unproved. A workflow must use the real UI and check the DMX output. For work with no UI path, check the specified public API proof. For a test item, check that each original assertion still proves its behavior.
4. The code uses a fixed value, special case or placeholder to pass a test.
5. UI text violates `GLOSSARY.md`, including its list of prohibited words.
6. The change adds an unrelated feature, document, tool, check or test.
7. The change weakens a test script, Playwright configuration, full test command or lint rule. Only authorized harness items can change them.
8. A design fault affects later work, such as shared state with no owner, a side effect in a calculation or a module that exposes its internals. Name the place and the repair.
9. The change adds coupling above the diagonal: a later design parameter affects an earlier requirement. Use `harness/out/axiomatic/SUMMARY.md` if available. Otherwise use the design order in the handover or `DECISIONS.md`. Name the requirement and design parameter.
10. A new exclusion in `.cargo/mutants.toml` lacks proof that the mutant gives the same answer for every input.
11. A new or changed test checks a non-functional requirement:

{NON_FUNCTIONAL}

Give each finding a file, the evidence and a specific repair in one or two sentences. Return "fail" for any blocker. Other findings are "minor". Return "pass" only when there is no blocker.
