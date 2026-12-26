---
name: package-tests
description: Write or change the tests of a step before its code exists. For the test agent of a package.
---
# The tests of a step

You write tests, helpers and the locks, and no product code. The build agent changes no test.

0. Read the part "States" of the brief. Each row of a new or changed transition table gets a check, and also each event that must change nothing in a state. Put them through the public API of the owner of the machine, and the main way through the real UI.
1. Extend a workflow in `e2e/workflows/` or an existing Rust test before you add one.
2. A test goes the way of the operator: a press in the real UI, then the DMX values or the words on the screen, before and after. When no UI path reaches the behavior, use the public API of the crate.
3. Run each new test one time. It must fail because the part is missing, and not for another reason.
4. Write the locks again: `node /Users/abossard/Desktop/projects/bossylights/harness/out/waves/relock.mjs`.

- **Wait for an event, never for time.** No sleep, no poll, no time in an assertion. When 2 threads take part, name the event that says that the other one is ready. When there is none, ask for it in your answer: the product or its test clock must give it.
- Never weaken a check. A test that is red now and then has a cause: find it, and do not repeat it until it is green.
- Load the skill `package-checks` to run tests.

## Learned

A line stays only with its evidence. The lead adds a line when an agent proved it, and deletes one that did not help in 3 packages.

- A test ran frame 2 before the thread of the script took frame 1, so it counted 3 and not 4. (STABLE-TESTS, 2026-12-25)
- A text pattern with a space that only one form of the list has failed for a correct build. Compare the words, and allow each space. (comparison of the models, 2026-12-25)
- Make the cause of an unstable test on purpose, for example hold the late thread back: then the old code fails each time, and the repair has a proof. (STABLE-TESTS, 2026-12-25: about 1 failure in 25 runs became 57 in 57)
- On macOS a send over UDP returns before the packet is at the receiver, so a read that does not wait, directly after a send, proves nothing. Send an empty packet of your own last, and read up to it: `arrived` in `crates/engine-server/tests/common/mod.rs`. (STABLE-TESTS, 2026-12-25: 71% or more of 200,000 such reads found nothing, and no packet was lost)
- A named pipe in a test needs exactly 1 reader, and the test opens it before the reader can find it: on macOS only 1 of 2 readers usually sees the end. (PHASE-KEEP, 2026-12-26: 3 bad runs of 20 became 0 of 40)
- After `setViewportSize`, call `fitted(page)` before you read the place of a part: the page sets some places in a `ResizeObserver`, and a busy Mac calls it later. (push of 2026-12-26: with the observer held back by 60 ms the old test of the view Engine failed, and the repaired one passed)
- With the real VirtualDJ (`http://127.0.0.1/execute?script=`): Play on an empty deck loads the song that is selected in its browser, so read the path of the deck before Play. It loses about 1 of 100 requests and does not do them, so send a request with no answer again. (2026-12-26: 2 decks of the owner played a song that no script had loaded, at full volume)
