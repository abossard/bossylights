---
name: package-checks
description: Run tests, clippy and builds in a checkout and read their results at low cost. For each agent that runs a command that can take longer than some seconds.
---
# Run tests and builds

`python3 scripts/try.py NAME -- COMMAND` starts a command, waits for it and gives only its result: the exit code, the failed tests with their reason, and the result lines. It keeps the line for the one Rust run and the one browser run of this Mac.

- When it "still runs", do other work first. Then ask with `python3 scripts/try.py NAME`, for some names in one call.
- One turn waits 230 seconds at most, also with 2 calls in one command. Then end the turn.
- Another way is fine when you need it. Then send 1 command that waits in a turn, as the last one, and at most 4 minutes: 2 waits in a turn run one after the other, and after 5 minutes your full context is paid again.
- Read an old log with `python3 design/look.py log FILE`.

| To prove | Command |
|---|---|
| A browser test | `npx playwright test FILE --grep TAG --workers 3` (1 worker for `shell.spec.ts`) |
| A Rust test | `cargo test --manifest-path crates/CRATE/Cargo.toml --test NAME` |
| The rules of the repository, before the last commit | `npm run test:checks` |
| Types and UI rules | `npm run test:ui`, `npx tsc -p e2e` |
| Clippy | `cargo clippy --manifest-path crates/CRATE/Cargo.toml --all-targets -- -D warnings` |

- Run the smallest test that proves your change. The merge runs all of them.
- Run no browser test beside a cargo command in one checkout: they share the program of the engine.
- A busy Mac is normal and no reason for a failure. A step that stops for long is a fault to explain.
- End each process that you started: `python3 scripts/try.py --stop NAME`. A test that hangs holds the engine slot and blocks all others.
- The one check agent reports a failure with its exact error and guesses no cause. When 1 of 2 runs fails, it is a failure.

## Learned

A line stays only with its evidence. The lead adds a line when an agent proved it, and deletes one that did not help in 3 packages.

- 283 of 964 turns only waited or read a log, for 16% of the cost. In all 17 cases of a context that was paid again, 2 to 4 waits were in one turn. (LONG-RUN, VISUALIZER-LIVE and DOCTOR, 2026-12-25)
- An agent put 2 calls of `try.py` in one command 9 times and waited 5 to 15 minutes. So it paid its context of 330,000 tokens again each time: $14 of $21. (NEW-STATE-TRIAL, 2026-12-26)
