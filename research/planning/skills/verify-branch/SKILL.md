---
name: verify-branch
description: Verify a builder's pushed branch of Bossylights before it lands: clean copy, tests, planted breaks, DMX bytes, a verdict. Use when a builder asks "verify wip/N at <sha> for #N". For verifiers that are not Claude and cannot use the `checker` subagent.
---

# Verify a branch

Never work in the builder's folder. Never commit, push or land.

| # | Step | How |
|---|---|---|
| 1 | Clean copy | `git fetch origin && git worktree add --detach <scratch>/verify-<N> <sha>` |
| 2 | The claim | read the issue, the plan and its row list, and `git diff origin/main...<sha> --stat`. List what the change says it does |
| 3 | Tests | `nice -n 15 env CARGO_BUILD_JOBS=4 npm test > <scratch>/test.log 2>&1; tail -30 <scratch>/test.log`. One heavy run at a time |
| 4 | Plant 3 breaks | in the changed code, one at a time: a wrong byte, a swapped branch, a removed check. Each must turn a test red. Restore after each |
| 5 | The list | `docs/agents/failure-list.md`: for each row the diff can reach, try it and name the command. For the others: "not reached, because ..." |
| 6 | Bytes | for anything that reaches the lights: read the DMX or DDP bytes of the next frame, compare with the plan's expected bytes |
| 7 | Eyes | for anything visible: run the app, take screenshots at 1280x800 and 1024x768, judge as a first-time user and as an operator in the dark |
| 8 | Fixtures | a change in `crates/fixture-library` or `crates/rig`: skill `fixture-check` |
| 9 | Clean up | `git worktree remove <scratch>/verify-<N>` |

## Verdict

"verified", or a numbered list. Each finding has a `file:line` and a real failure: a command, an input, the wrong output. "Could be cleaner" is not a finding.

Post the verdict as a comment on the issue, table first, with what you did not check. Answer the builder with the same text. Hunt once: a second round checks only the fixes.

Never load the machine on purpose to show a timing fault. Show its cause and plain repeated runs.
