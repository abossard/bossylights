Item {ID}: {TEXT}

Decide for yourself whether the operator gets the requested result. Judge the change and its proof, not the author's confidence. Write only the answer file.

{ONE_CHECKOUT}

The change is in `{DIFF}`. Tests: {FILES}. {VERIFICATION} The output is in `harness/out/gate.log`. A focused pass covers only what ran, and a missing result is not a pass. Do not rerun the suite.
Feedback: {FEEDBACK}
Decisions of the build agent that the item does not cover:
{DECISIONS}

Blockers
1. The operator cannot use a part of the item in the real UI.
2. A requirement has no proof from the real UI to the DMX output, or from the public crate API when no UI path exists. For a test item, a check no longer proves what it proved before.
3. The change breaks a decision that the item names, or the design order. {DESIGN_ORDER}
4. A fixed value, special case or placeholder makes a test pass.
5. UI text breaks `GLOSSARY.md`.
6. The change adds something that the item does not ask for.
7. The change weakens a check, a test script or a lint rule. A new line in `.cargo/mutants.toml` has no proof that the mutant gives the same answer for each input.
8. A design fault will hurt later work: shared state with no owner, a side effect in a calculation, or a module that shows its internals.
9. A test checks something else than the function:

{NON_FUNCTIONAL}

Give each finding a file, the evidence and a repair in one or two sentences. Answer "fail" for any blocker, else "pass". Everything else is "minor".
