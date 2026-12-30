Create a show, open an existing show and return to a recent show. (one work item)

Use `@SHOW-OPEN` on each test. Add the tag of each part that the test covers.

`@SHOW-OPEN` FR11 Restore a show, DP11 Show file reader: press Open and select an existing show to replace the current show without a restart. The desk saves changes to the selected file and opens it at the next start with the same DMX output for the same cue. (Q45)

`@SHOW-NEW` FR11 Keep a new show, DP11 Show file writer: press New to start an empty show in a new file and keep the previous file intact. Set up the garage rig, save a cue and start the desk again to check that the new show opens and the cue gives the same DMX output. (Q45)

`@SHOW-RECENT` FR11 Restore a show, DP11 Recent files: the desk remembers recent show files across starts. Press a file in Recent files to open it, save a change and open it again to check the same DMX output. (Q45)

The owner approved changes to test coordination on 2026-12-21. Keep the checks for live file selection, reads and writes. Two tests use the old helper `keep` with no locator. Remove its unused locator argument and the `None` for that argument at its two calls. Use the default location there. Leave the real locator and recent files in the server path through `keep_at`. Remove the ineffective field exclusion when its cause goes away. Keep every existing input, user action and expected value.

The test must know when the pending automatic save finished, even if it failed or a fault skipped it. Observe the writer in the test build only. Let it finish its normal work. Then read and check the file once. Never force a save for this check. Use the one keeper for the test in the server process and for the one in a child process. Check initial show status from the first complete picture when no change is pending. A different terminal status must fail immediately. Give each child engine a private temporary working directory so that a fault accepting a relative path cannot write into the checkout. The drop of the child must release that directory. Keep the same requests and assertions.

Use the verified drafts under `harness/out/test-progress/autosave/` after checking them against this step. Keep the test and build roles separate. All seven affected cases passed with the observation. The six replays in that folder failed at the file check on the actual mutations. The normal server executable had no test route. Keep these changes out of the shipping API. (owner, 2026-12-21)
