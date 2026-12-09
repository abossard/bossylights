# Rules for agents

Read `PRODUCT.md`, `GLOSSARY.md` and `PLAN.md` before you work. `DECISIONS.md` gives the reason for each rule.

## Work

- Do the next open item in `PLAN.md`. Mark it done in the same change.
- Work on `main`. Do not make a branch or a worktree.
- The plan and the state are in `PLAN.md`. Do not make GitHub issues. This replaces a general rule that puts the state in an issue.
- A handover is an entry in the handover log of `PLAN.md`.
- Do only what the item asks. Do not add documents, tools or checks that no item asks for.

## Tests

- First write one end-to-end test for the workflow. It goes from a press in the real UI to the DMX values at the output.
- The agent that writes the test does not write the implementation.
- A feature is done when its end-to-end test passes.
- A module test at the public API of a crate is acceptable. Do not write unit tests.
- Use the garage rig for all tests.
- The full suite must run in less than 2 minutes. There is no CI. The local suite is the gate.

## Product

- The operator must be able to use each feature in the UI. An engine function with no UI is not done.
- Build the UI in `ui/` only, on the Rust engine. Do not make a second app or a second engine.
- Use only the terms of `GLOSSARY.md` in the UI. Add a new term to the glossary first.

## Language

- All text for a person follows ASD-STE100: active voice, simple tenses, one topic for each sentence, short sentences.
- Use one precise name for each thing, the name that a lighting designer uses. For example: UI, fixture, intensity, DMX output.
- Do not put words from the code or the process into the UI.
