---
name: build-and-test
description: Use when you write or change Bossylights product code or tests - "add the test for row 3", "build slice 2", "fix this test", a red test, a new crate, ui file or dependency. Holds red tests first, table tests, the end-to-end DMX test, the engine slot, and the traps of timing, serial links and the hidden web view.
---

# Build and test

Read `docs/coding.md` first.

Use [Repowise](../use-repowise/SKILL.md) to find affected callers and candidate tests. Check the results on your branch. Run the tests that the ticket requires.

1. **Red first.** Write the tests before the code, and see them fail.
2. **Table tests.** Each state table is one table test: a case per row and per cell. A cell "as X" is its own case. Tests are parametrized, as in the files beside them.
3. **End to end.** Every feature has an end-to-end test that checks the DMX output. A press is in the very next frame: the test reads the bytes of the next frame, not "soon".
4. **One engine.** A test holds at most one engine. Every test engine waits for the one engine slot of the machine (`engine-slot`, see `AGENTS.md`).
5. **Expected values** come from the plan (`ticket-plan`, part 3).
6. **One full run.** `npm run verify` (`verify-branch`) runs every suite that the change reaches, once for each ticket. Before it, run only the tests of the files you changed. A heavy run (a whole suite) starts as `nice -n 15 env CARGO_BUILD_JOBS=4 <command>`. Output to a file, read the tail. The machine rules: `docs/agents/owner-rules.md`, Machine.
7. **A correction.** The owner corrects you: `correct`. A correction comes a second time: `principle-encode-lessons-in-structure`. Our rules: `docs/agents/owner-rules.md`, Skills from pstack.

| Trap | |
|---|---|
| Timing | CI judges what is sent, a real machine judges timing. No test asserts a time under one second |
| Serial links | count what the device accepted, not what was sent |
| Hidden web view | it does not draw: a capture is blank. Say what was not seen |

Next: the code is done, the tests are green: `verify-branch`.
