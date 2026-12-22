# Rules for agents

Read `PRODUCT.md` and `GLOSSARY.md` before you work. `node harness/run.mjs plan-index` prints the index of the plan. Then read only the `task.md` of your item. `DECISIONS.md` and `decisions/` give the reason for each rule.

## Work

- Work on `main`. Do not make a branch or a worktree. Commit and push often.
- Roads exception (owner, 2026-12-21): only the harness can create a reusable branch and checkout for an assigned road. It can also create the isolated verification checkout. Use only the approved sibling site `<main>-roads/`. A worker stays in its assigned checkout. It must not create, switch or push branches. Each checkout has its own `harness/out/`, reports, dependencies and shared `target/`.
- All work happens in this checkout. Make no copy of the repository, no read copy of a file, and no target folder (`CARGO_TARGET_DIR`) or session folder of your own. Write scratch files only in `harness/out/` and build output only in the shared `target/`.
- Exception: the on-demand mutation run uses the defaults of cargo-mutants and StrykerJS, with copies of the repository in temp folders (owner, 2026-12-19). The mutation step of each item stays in this checkout.
- The plan and the state are in `plan/`: one folder for each item, and the parent folder of an item gives its state. `harness/plan.mjs` describes it.
- A handover is a new file in `plan/handover/`, with the next number.
- Do only what the item asks. Do not add documents, tools or checks that no item asks for.

## Harness

- The harness in `harness/` builds the items of `plan/`. Its commands are in the header of `harness/run.mjs`. An orchestrator follows `harness/prompts/orchestrator.md`.
- While a step of the harness is active, the script owns `git commit`, `git push` and `plan/`. A hook refuses these to each agent.
- The tests of the workflows are in `e2e/workflows/<workflow>.spec.ts`. A test shows the items that it covers with tags, for example `{ tag: ["@CUE-RECORD"] }`. Only the test agent changes these files.
- Do not change `harness/` or `.claude/settings.json` in a harness step. Test the harness with `node --test harness/plan.test.mjs harness/run.test.mjs`.

## Tests

- First write the end-to-end test for the workflow, or extend an existing test. Deep tests are better than many short tests. A test goes from a press in the real UI to the DMX values at the output.
- The agent that writes the test does not write the implementation.
- A feature is done when its end-to-end test passes.
- A module test at the public API of a crate is acceptable. Do not write unit tests.
- Use the garage rig for all tests.
- There is no CI. The local suite is the gate.

## Performance

This rule is very important.

- Design for speed first: a pure, efficient and direct software design, with few copies and efficient operations in general.
- Show the load. Each running part, for example each running FX, reports its own load to the system. This is better than hard optimization of each part now.
- Do not set hard numbers for non-functional requirements (time, speed, memory, a frame budget). They can depend on the hardware, and an arbitrary number forces wrong work.
- Optimize with profiling and measurement: clean the design, and reduce the CPU operations that the measurement shows.
- The core of the engine is easy to profile. When each workflow passes end to end, the load reports show where to optimize.
- A test does not assert an absolute number for time, speed or memory.

## Owner review

- Let the owner try the behavior in the real product. If it is not available, use an interactive simulation. Mark it as a simulation.
- Give immediate feedback for each action. To compare versions, let the owner try the same action in each version and pick or rate the result.
- Do not ask the owner to read prose, compare written options or review technical details. Use only terms from the product UI. Keep technical evidence for the team.
- Give the most weight to the owner's approval after use of the real product. Record the version and behavior that the owner tried. A rating of a simulation applies only to that simulation. No answer means no approval.

## Product

- The operator must be able to use each feature in the UI. An engine function with no UI is not done.
- Build the UI in `ui/` only, on the Rust engine. Do not make a second app or a second engine.
- Use only the terms of `GLOSSARY.md` in the UI. Add a new term to the glossary first.

## Language

- Text that an operator or the owner reads directly follows ASD-STE100: the UI, the manual, questions and reports to the owner. Write code comments, plans, handovers, worker notes and commits in plain, natural English.
- Use one precise name for each thing, the name that a lighting designer uses. For example: UI, fixture, intensity, DMX output.
- Do not put words from the code or the process into the UI.
- Use the common verbs of engineering. A test that waits for an expected state that does not come "times out"; it does not "hang" ("hang" means a freeze). Do not use physical verbs, such as sit or hear, for abstract things.
