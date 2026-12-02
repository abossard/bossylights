---
name: land-ticket
description: Check, verify and land one slice of a Bossylights ticket, then hand it over. Use when the code of a slice is done and its own tests are green.
---

# From green tests to a pull request

| # | Step | Command or rule |
|---|---|---|
| 1 | Merge main | `git -C ../wip-<N> merge origin/main`. Conflict in a generated file: skill `regen` |
| 2 | All checks | in the worktree: `nice -n 15 env CARGO_BUILD_JOBS=4 npm test > /tmp/test-<N>.log 2>&1; tail -30 /tmp/test-<N>.log`. One heavy run at a time |
| 3 | Commit and push | the branch only. No `Co-Authored-By`, no "Generated with" |
| 4 | Verify | `nice -n 15 env CARGO_BUILD_JOBS=4 npm run verify -- <sha>`. Note what it leaves to CI |
| 5 | Independent check | `tuios ask-agent -s bossy-crew -w <verifier> "<you>: verify wip/<N> at <sha> for #<N>"`. At most two fix rounds, then mail the lead |
| 6 | Message file | plain words, what the owner gets. Last line `(closes #<N>)` on the last slice only |
| 7 | Land | **from the main checkout**: `npm run land -- wip/<N> <message-file>`. It opens the pull request with auto-merge and returns. Do not wait for CI |
| 8 | Issue | one comment per slice. After the last: the hand-over (skill `hand-over`) |
| 9 | Status and mail | update your `STATUS-dev*.md`, mail the lead one line with `pr`, `issue`, `slice`, `mutants_missed`, `checker`, `e2e_dmx` |

## When it goes wrong

| You see | Do |
|---|---|
| `land` refuses: the tree is not verified | `main` moved. Step 1, push, step 4, land again |
| A macOS job "not acquired by Runner" | `gh run rerun <id> --failed` |
| "Mutants of a diff" is red | kill the mutant with a test, or pin it where it lives with the reason. Push, verify, land again |
| A test is red on a tree your diff cannot reach | open "Flaky test: ..." first. One rerun, with the issue named |
| The machine is slow | nothing. Load is normal: no wait, no retry, no raised limit |
