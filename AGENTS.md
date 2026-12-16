# Rules for agents

Read `PRODUCT.md` and `GLOSSARY.md` before you work. `node harness/run.mjs plan-index` prints the index of the plan. Then read only the `task.md` of your item. `DECISIONS.md` gives the reason for each rule.

## Work

- Do the next open item of the plan (`node harness/run.mjs status`). Mark it done in the same change: move its folder from `plan/open/` to `plan/done/`.
- Work on `main`. Do not make a branch or a worktree. Commit and push often.
- All work happens in this checkout. Make no copy of the repository, no read copy of a file, and no target folder (`CARGO_TARGET_DIR`) or session folder of your own. Write scratch files only in `harness/out/` and build output only in the shared `target/`.
- The plan and the state are in `plan/`: one folder for each item, and the parent folder of an item gives its state. `harness/plan.mjs` describes it. Do not make GitHub issues. This replaces a general rule that puts the state in an issue.
- A handover is a new file in `plan/handover/`, with the next number.
- Do only what the item asks. Do not add documents, tools or checks that no item asks for.

## Harness

- The agent harness in `harness/` builds the items of `plan/`. `node harness/run.mjs status` shows its state.
- To build the plan, an orchestrator in a TUIOS pane follows `harness/prompts/orchestrator.md`: it runs `node harness/run.mjs build-plan --panes tuios`. Without panes, `node harness/run.mjs build-plan` runs each step as a headless call.
- While a step of the harness is active, the script owns `git commit`, `git push` and `plan/`. A hook refuses these to each agent.
- The harness makes one commit for each item or slice, and pushes it to `origin/main`.
- The tests of the workflows are in `e2e/workflows/<workflow>.spec.ts`. A test shows the items that it covers with tags, for example `{ tag: ["@CUE-RECORD"] }`. Only the test agent changes these files.
- Do not change `harness/` or `.claude/settings.json` in a harness step. Test the harness with `node --test harness/plan.test.mjs harness/run.test.mjs`.

## Tests

- First write the end-to-end test for the workflow, or extend an existing test. Deep tests are better than many short tests. A test goes from a press in the real UI to the DMX values at the output.
- The agent that writes the test does not write the implementation.
- A feature is done when its end-to-end test passes.
- A module test at the public API of a crate is acceptable. Do not write unit tests.
- Use the garage rig for all tests.
- The full suite should run in about 2 minutes. A longer run is not a failure. There is no CI. The local suite is the gate.

## Product

- The operator must be able to use each feature in the UI. An engine function with no UI is not done.
- Build the UI in `ui/` only, on the Rust engine. Do not make a second app or a second engine.
- Use only the terms of `GLOSSARY.md` in the UI. Add a new term to the glossary first.

## Language

- All text for a person follows ASD-STE100: active voice, simple tenses, one topic for each sentence, short sentences.
- Use one precise name for each thing, the name that a lighting designer uses. For example: UI, fixture, intensity, DMX output.
- Do not put words from the code or the process into the UI.
